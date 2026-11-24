from datetime import datetime
from dotenv import load_dotenv
from decouple import config as config_env
import base64
from sqlalchemy import text
from error_handling import APIError

# Cargar variables de entorno
load_dotenv()  # Carga .env por defecto


def construir_payload_sri(proforma, detalles, secuencia_sri, datos_empresa, datos_cliente, forma_pago, ciacodigo, loccodigo, facnumfac, info_adicional=None, connection=None):
    """
    Construye el payload JSON para la API de facturación electrónica.
    Este payload será enviado a /IntegracionFacturacionElectronica/emisionFactura
    """

    if info_adicional is None:
        info_adicional = []

    # Mapeo de formas de pago según la lógica del SRI
    MAPEO_FORMA_PAGO_SRI = {
        "CC": {"codigo": "01", "leyenda": "SIN UTILIZACIÓN DEL SISTEMA FINANCIERO"},
        "TD": {"codigo": "16", "leyenda": "TARJETA DE DÉBITO"},
        "TC": {"codigo": "19", "leyenda": "TARJETA DE CRÉDITO"},
        "CH": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
        "TR": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
        "CR": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
    }

    try:
        codigo_sri_pago = MAPEO_FORMA_PAGO_SRI[forma_pago["fortipo"]]["codigo"]
    except Exception:
        raise APIError(f"Forma de pago {forma_pago['fortipo']} no encontrada")

    # ========== OBTENER TARIFAS DE IVA DESDE LA BD ==========
    tarifas_iva = []
    if connection is not None:
        try:
            query_tarifas = """
                SELECT codigo, porcentaje
                FROM siacsritarifaiva
            """
            tarifas_iva_rows = connection.execute(text(query_tarifas)).mappings().all()
            tarifas_iva = [dict(row) for row in tarifas_iva_rows]
        except Exception:
            raise APIError("Tabla de Tarifas de iva no configurada en la base de datos")

    # ========== FUNCIONES AUXILIARES ==========
    def mapear_codigo_porcentaje_iva(porcentaje):
        """
        Mapea el porcentaje de IVA al código del SRI.
        Busca en las tarifas de IVA de la tabla siacsritarifaiva
        """
        for tarifa in tarifas_iva:
            if float(tarifa["porcentaje"]) == float(porcentaje):
                return tarifa["codigo"]
        # Si no encuentra el porcentaje en las tarifas, lanza error
        raise APIError(f"No se encontró el código SRI para el porcentaje de IVA: {porcentaje}%. Verifique la tabla siacsritarifaiva.")

    def get_tipo_identificacion(ruc):
        """Determina el tipo de identificación según el RUC"""
        if ruc == "9999999999999":
            return "07"  # Consumidor Final
        elif len(ruc) == 13:
            return "04"  # RUC
        elif len(ruc) == 10:
            return "05"  # Cédula
        return "06"  # Pasaporte

    # ========== AGRUPAR IMPUESTOS POR PORCENTAJE ==========
    impuestos_agrupados = {}
    for detalle in detalles:
        iva_pct = int(float(detalle["pediva"]))
        if iva_pct not in impuestos_agrupados:
            impuestos_agrupados[iva_pct] = {"base_imponible": 0, "valor": 0}
        base = float(detalle["pedcantidad"]) * float(detalle["pedpreven"]) - float(detalle.get("pedvaldesc", 0))
        impuestos_agrupados[iva_pct]["base_imponible"] += base
        impuestos_agrupados[iva_pct]["valor"] += float(detalle.get("pedvaliva", 0))

    # ========== CONSTRUIR TOTALES IMPUESTOS ==========
    totales_impuestos = []
    for iva_pct, valores in impuestos_agrupados.items():
        totales_impuestos.append({"codigo": "2", "codigo_porcentaje": mapear_codigo_porcentaje_iva(iva_pct), "base_imponible": round(valores["base_imponible"], 2), "valor": round(valores["valor"], 2)})  # El codigo significa que el impuesto es de tipo IVA

    # ========== CONSTRUIR DETALLES ==========
    detalles_sri = []
    for detalle in detalles:
        base_imponible = float(detalle["pedcantidad"]) * float(detalle["pedpreven"]) - float(detalle.get("pedvaldesc", 0))
        iva_pct = int(float(detalle["pediva"]))

        detalle_sri = {
            "codigo_principal": detalle["artcodigo"],
            "codigo_auxiliar": detalle["artcodigo"],
            "descripcion": detalle["artdescri"],
            "cantidad": float(detalle["pedcantidad"]),
            "precio_unitario": float(detalle["pedpreven"]),
            "descuento": float(detalle.get("pedvaldesc", 0)),
            "precio_total_sin_impuesto": round(base_imponible, 2),
            "impuestos": [],
            "detalles_adicionales": [],
        }

        detalle_sri["impuestos"].append({"codigo": "2", "codigo_porcentaje": mapear_codigo_porcentaje_iva(iva_pct), "tarifa": float(iva_pct), "base_imponible": round(base_imponible, 2), "valor": round(float(detalle.get("pedvaliva", 0)), 2)})

        if detalle.get("peddetalleadicional") or detalle.get("facdetalleadicional"):
            valor_detalle = detalle.get("peddetalleadicional") or detalle.get("facdetalleadicional", "")
            detalle_sri["detalles_adicionales"].append({"nombre": "Detalle", "valor": valor_detalle})

        detalles_sri.append(detalle_sri)

    # ========== CONSTRUIR INFO ADICIONAL ==========
    info_adicional_sri = []
    for info in info_adicional:
        info_adicional_sri.append({"nombre": info.get("nombre", info.get("pedclave", "")), "valor": info.get("valor", info.get("pedvalor", ""))})

    info_adicional_sri.append({"nombre": "RUC Proveedor", "valor": "0993370538001"})  # Ruc Proveedor

    # Observación: solo agregar si peddetalle tiene contenido real
    peddetalle = proforma.get("peddetalle")
    if peddetalle and str(peddetalle).strip():
        info_adicional_sri.append({"nombre": "Observación", "valor": str(peddetalle).strip()})

    # ========== CONSTRUIR DATOS CORREO ==========
    query_correo = """
        SELECT emailsmtp, emailmascara, emailsalida, emailtema,
            emailsubject, emailmensaje
        FROM cgblocal
        WHERE ciacodigo = :ciacodigo AND loccodigo = :loccodigo
    """
    result_datos_correo = connection.execute(text(query_correo), {"ciacodigo": ciacodigo, "loccodigo": loccodigo}).mappings().first()

    # ========== CONSTRUIR PAYLOAD COMPLETO ==========
    # NOTA: Este payload se envía directamente a emisionFactura
    payload = {
        "ciacodigo": ciacodigo,
        "loccodigo": loccodigo,
        "facnumfac": facnumfac,
        "tipo_proceso": "0",
        "tipo_documento": "01",
        "tipo_emision": "1",
        "ambiente": config_env("INTEGRACION_FACTURACION_ELECTRONICA_AMBIENTE"),  # Pruebas (1=Pruebas, 2=Producción)
        "offline": "N",
        "configuracion": {"directorio_raiz": "", "correo_reenvio": ""},
        "info_tributaria": {
            "razon_social": datos_empresa["ciasrirazon"],
            "nombre_comercial": datos_empresa.get("ciadescri", ""),
            "ruc": datos_empresa["ciaruc"],
            "estab": secuencia_sri["sriserie01"],
            "pto_emi": secuencia_sri["sriserie02"],
            "secuencial": f"{secuencia_sri['srisecact']:09}",
            "dir_matriz": datos_empresa.get("ciadirec"),
            "logo": base64.b64encode(datos_empresa["cialogo"]).decode("utf-8") if datos_empresa.get("cialogo") else "",
        },
        "info_factura": {
            "fecha_emision": datetime.now().strftime("%d/%m/%Y"),
            "dir_establecimiento": datos_empresa.get("ciadirec"),
            "contribuyente_especial": "",  # TODO: Buscar de dónde obtener este campo
            "obligado_contabilidad": "SI" if datos_empresa.get("ciacontabilidad") != 0 else "NO",
            "tipo_identificacion_comprador": get_tipo_identificacion(datos_cliente["cliruc"]),
            "razon_social_comprador": datos_cliente["clinombre"],
            "identificacion_comprador": datos_cliente["cliruc"],
            "guia_remision": "",  # TODO: Implementar si hay guía
            "total_sin_impuestos": round(float(proforma["pedsubtot"]), 2),
            "total_descuento": round(float(proforma.get("peddesdirecto", 0)), 2),
            "propina": 0.00,  # TODO: Implementar si aplica
            "importe_total": round(float(proforma["pedtotal"]), 2),
            "moneda": "DOLAR",
        },
        "totales_impuestos": totales_impuestos,
        "pagos": [{"fortipo": forma_pago["fortipo"], "forma_pago": codigo_sri_pago, "total": round(float(proforma["pedtotal"]), 2), "plazo": str(forma_pago.get("fordias", "")), "unidad_tiempo": "dias" if forma_pago.get("fordias", 0) > 0 else ""}],
        "detalles": detalles_sri,
        "info_adicional": info_adicional_sri,
        "retenciones": [],  # TODO: Implementar si hay retenciones
        "datos_correo": {
            "smtp_host": result_datos_correo["emailsmtp"],  # Host SMTP
            "puerto": result_datos_correo["emailmascara"],  # Puerto
            "email_salida": result_datos_correo["emailsalida"],  # Remitente
            "clave_email": result_datos_correo["emailtema"],  # Contraseña
            "destinatario": datos_cliente.get("cliemail", ""),  # Cliente
            "asunto": result_datos_correo["emailsubject"],  # Subject
            "mensaje": result_datos_correo["emailmensaje"],  # Cuerpo
        },
        "flags_adicionales": {"guia": "N", "agente_retencion_num_res": "", "rimpe": ""},  # TODO: Verificar en siaccia si aplica RIMPE
    }

    return payload
