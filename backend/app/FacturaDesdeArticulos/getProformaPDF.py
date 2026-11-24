from flask import request
from app.FacturaDesdeArticulos import bp
from app.extensions import db
from flask_jwt_extended import get_jwt, jwt_required
from sqlalchemy import text
from app.db import get_session
from error_handling import api_endpoint, NotFoundError, APIError
from app.IntegracionFacturacionElectronica.utils.generate_proforma_pdf import generate_proforma_pdf
from app.FacturaDesdeArticulos.utils.construir_payload_sri import (
    construir_payload_sri,
)
import base64


# Mapeo SRI tipo identificación → etiqueta corta para el RIDE
TIPO_ID_SRI_A_CORTO = {
    "04": "R",  # RUC
    "05": "C",  # Cédula
    "06": "P",  # Pasaporte
    "07": "O",  # Consumidor final / Otro
}

# Mapeo SRI forma de pago → texto RIDE
MAPEO_FORMA_PAGO_SRI = {
    "CC": {"codigo": "01", "leyenda": "SIN UTILIZACIÓN DEL SISTEMA FINANCIERO"},
    "TD": {"codigo": "16", "leyenda": "TARJETA DE DÉBITO"},
    "TC": {"codigo": "19", "leyenda": "TARJETA DE CRÉDITO"},
    "CH": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
    "TR": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
    "CR": {"codigo": "20", "leyenda": "OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO"},
}


@bp.route("/getProformaPDF/<pednumped>", methods=["GET"])
@jwt_required()
@api_endpoint
def getProformaPDF(pednumped):
    """
    Genera el PDF (tipo RIDE) de una PROFORMA.

    NO convierte en factura, NO toca secuencias SRI, NO cambia estado.
    Reutiliza `construir_payload_sri` para obtener los cálculos tributarios
    (bases, IVA, totales) y arma el dict que consume `generate_proforma_pdf`.
    """
    claims = get_jwt()
    clicianonBD = claims["seleccion"]["clicianonBD"]
    ciacodigo = claims["seleccion"]["cliciaciacodigo"]
    loccodigo = claims["localidad"]["loccodigo"]

    db.session = get_session(clicianonBD)
    engine = db.session.bind

    with engine.connect() as connection:
        # ========== 1. CABECERA DE LA PROFORMA ==========
        cabecera = (
            connection.execute(
                text(
                    """
                    SELECT pednumped, loccodigo, moncodigo, clicodigo,
                           pedfecemi, pedfecven, pedtivacer, pedtivapor,
                           pedsubtot, pediva, pedtotal, pedstatus, peddetalle,
                           peddesglobal, peddesdirecto, pedrecargo, pedporiva,
                           forintmen, fordias, fortipo, factippag,
                           peddirent, nomcontacto, contelef,
                           vencodigo, zoncodigo, cjacodigo
                    FROM facped
                    WHERE ciacodigo = :ciacodigo
                      AND loccodigo = :loccodigo
                      AND pednumped = :pednumped
                    """
                ),
                {
                    "ciacodigo": ciacodigo,
                    "loccodigo": loccodigo,
                    "pednumped": pednumped,
                },
            )
            .mappings()
            .first()
        )
        if not cabecera:
            raise NotFoundError(f"Proforma {pednumped} no encontrada")

        # ========== 2. EMPRESA ==========
        empresa = (
            connection.execute(
                text(
                    """
                    SELECT ciasrirazon, ciadescri, ciaruc, ciasridirmatriz,
                           ciadirec, ciatelefono1, ciaemail, ciacontabilidad,
                           cialogo, cianumresolucion
                    FROM siaccia
                    WHERE ciacodigo = :ciacodigo
                    """
                ),
                {"ciacodigo": ciacodigo},
            )
            .mappings()
            .first()
        )
        if not empresa:
            raise APIError(f"No se encontraron datos de la empresa {ciacodigo}")

        # ========== 3. CLIENTE ==========
        cliente = (
            connection.execute(
                text(
                    """
                    SELECT clicodigo, clinombre, cliruc, clidirec,
                           clirepres, clitelef1, cliemail,
                           cliidencon, zoncodigo, tipcodigo, regcodigo,
                           ciucodigo, procodigo
                    FROM cxcmcli
                    WHERE ciacodigo = :ciacodigo AND clicodigo = :clicodigo
                    """
                ),
                {
                    "ciacodigo": ciacodigo,
                    "clicodigo": cabecera["clicodigo"],
                },
            )
            .mappings()
            .first()
        )
        if not cliente:
            raise APIError(f"No se encontró el cliente {cabecera['clicodigo']}")

        # ========== 4. FORMA DE PAGO ==========
        forma_pago = (
            connection.execute(
                text(
                    """
                    SELECT factippag, fordescri, fordias, fortipo, forcuotas,
                           foranticipo, forintmen, forpromocion, fordescuento,
                           foraprocredito, foraprologistica, foraprocliente,
                           foraplianti
                    FROM cxcbformapag
                    WHERE ciacodigo = :ciacodigo AND factippag = :factippag
                    """
                ),
                {
                    "ciacodigo": ciacodigo,
                    "factippag": cabecera["factippag"],
                },
            )
            .mappings()
            .first()
        )
        if not forma_pago:
            raise APIError(f"No se encontró la forma de pago {cabecera['factippag']}")

        # ========== 5. DETALLES ==========
        detalles = (
            connection.execute(
                text(
                    """
                    SELECT pedsecuen, artcodigo, artdescri, pedcantidad,
                           pedpreven, pedpordesc, pedvaldesc, pedvaliva,
                           pediva, pedvalor, pedvaltot, pedapliiva,
                           medcodigo, peddetalleadicional
                    FROM fatped
                    WHERE ciacodigo = :ciacodigo
                      AND loccodigo = :loccodigo
                      AND pednumped = :pednumped
                    ORDER BY pedsecuen
                    """
                ),
                {
                    "ciacodigo": ciacodigo,
                    "loccodigo": loccodigo,
                    "pednumped": pednumped,
                },
            )
            .mappings()
            .all()
        )
        if not detalles:
            raise APIError(f"La proforma {pednumped} no tiene detalles")

        # ========== 6. INFO ADICIONAL ==========
        info_adicional_rows = (
            connection.execute(
                text(
                    """
                    SELECT pedclave, pedvalor, pedorden
                    FROM pedinfoadicional
                    WHERE ciacodigo = :ciacodigo
                      AND loccodigo = :loccodigo
                      AND pednumped = :pednumped
                    ORDER BY pedorden
                    """
                ),
                {
                    "ciacodigo": ciacodigo,
                    "loccodigo": loccodigo,
                    "pednumped": pednumped,
                },
            )
            .mappings()
            .all()
        )
        info_adicional = [{"nombre": r["pedclave"], "valor": r["pedvalor"]} for r in info_adicional_rows]

        # ========== 7. construir_payload_sri (lectura, no persiste) ==========
        # Si falla, se propaga el error: NO inventamos datos tributarios.
        payload_sri = construir_payload_sri(
            proforma=cabecera,
            detalles=detalles,
            secuencia_sri={
                "sriserie01": cabecera.get("loccodigo"),
                "sriserie02": "001",
                "srisecact": 0,
                "srisecini": 0,
                "srisecfin": 0,
                "sriautnumero": "",
            },
            datos_empresa=empresa,
            datos_cliente=cliente,
            forma_pago=forma_pago,
            ciacodigo=ciacodigo,
            loccodigo=loccodigo,
            facnumfac=pednumped,  # obligatorio en la firma, no aplica al PDF
            info_adicional=info_adicional,
            connection=connection,
        )

        # ========== 8. MAPEAR payload_sri → dict del PDF ==========
        proforma_data = _map_payload_to_pdf_data(
            cabecera=cabecera,
            empresa=empresa,
            cliente=cliente,
            forma_pago=forma_pago,
            info_adicional_rows=info_adicional_rows,
            payload_sri=payload_sri,
            connection=connection,
        )

        # ========== 9. GENERAR PDF EN MEMORIA ==========
        pdf_bytes, error, _ = generate_proforma_pdf(proforma_data)
        if error:
            raise APIError(error)

        pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")

        return {
            "msg": "PROFORMA PDF generada",
            "ridePDF": pdf_b64,
            "numeroProforma": proforma_data["numero_proforma"],
            "nombreArchivoDescargado": f"{proforma_data['numero_proforma']}.pdf",
        }


# ============================================================
# MAPEO: payload_sri → dict para generate_proforma_pdf
# ============================================================
def _map_payload_to_pdf_data(
    cabecera,
    empresa,
    cliente,
    forma_pago,
    info_adicional_rows,
    payload_sri,
    connection,
):
    """
    Transforma la respuesta de construir_payload_sri al dict que consume
    generate_proforma_pdf.

    Regla: si un dato no existe en el payload, se deja vacío ("" / 0.0 / None).
    NO se inventan valores funcionales (tipo ID, forma pago, etc.).
    """

    def fmt(v):
        return v.strftime("%d/%m/%Y") if hasattr(v, "strftime") else str(v or "")

    # --- Traducción código SRI de IVA → porcentaje (fuente: siacsritarifaiva) ---
    tarifas_rows = connection.execute(text("SELECT codigo, porcentaje FROM siacsritarifaiva")).mappings().all()
    codigo_a_pct = {}
    for t in tarifas_rows:
        try:
            codigo_a_pct[str(t["codigo"])] = float(t["porcentaje"])
        except (TypeError, ValueError):
            continue

    # --- Subtotales por tarifa (solo 0, 5, 15 son válidos para el RIDE) ---
    subtotal_0 = subtotal_5 = subtotal_15 = 0.0
    iva_5 = iva_15 = 0.0

    for imp in payload_sri.get("totales_impuestos", []):
        codigo_pct = str(imp.get("codigo_porcentaje", ""))
        if codigo_pct not in codigo_a_pct:
            raise APIError(f"Código de porcentaje IVA '{codigo_pct}' no existe en siacsritarifaiva. " "No se puede construir el subtotal del RIDE.")
        pct = codigo_a_pct[codigo_pct]
        base = float(imp.get("base_imponible", 0) or 0)
        valor = float(imp.get("valor", 0) or 0)
        if pct == 0:
            subtotal_0 += base
        elif pct == 5:
            subtotal_5 += base
            iva_5 += valor
        elif pct == 15:
            subtotal_15 += base
            iva_15 += valor
        else:
            raise APIError(f"El RIDE de proforma no contempla la tarifa IVA {pct}%. " "Agrega la fila correspondiente en generate_proforma_pdf.")

    # --- Detalles (aplanar impuestos al formato del RIDE) ---
    det_list = []
    for d in payload_sri.get("detalles", []):
        impuestos = d.get("impuestos") or []
        if not impuestos:
            raise APIError(f"El detalle '{d.get('descripcion', '')}' no tiene impuestos. " "No se puede construir el RIDE.")
        iva_info = impuestos[0]
        det_list.append(
            {
                "codigo_principal": d.get("codigo_principal", ""),
                "descripcion": d.get("descripcion", ""),
                "cantidad": float(d.get("cantidad", 0) or 0),
                "precio_unitario": float(d.get("precio_unitario", 0) or 0),
                "descuento": float(d.get("descuento", 0) or 0),
                "precio_total_sin_impuesto": float(d.get("precio_total_sin_impuesto", 0) or 0),
                "codigo_porcentaje_iva": str(iva_info.get("codigo_porcentaje", "")),
                "valor_iva": float(iva_info.get("valor", 0) or 0),
            }
        )

    # --- Datos empresa (directo de siaccia, no del payload) ---
    logo_bytes = None
    if empresa.get("cialogo"):
        logo_bytes = bytes(empresa["cialogo"])
    obligado = "SI" if empresa.get("ciacontabilidad") else "NO"

    # --- Datos cliente (del payload: la lógica de tipo ID ya está resuelta allí) ---
    info_fac = payload_sri["info_factura"]
    tipo_id_sri = info_fac.get("tipo_identificacion_comprador", "")
    if not tipo_id_sri:
        raise APIError("El payload no trae tipo de identificación del comprador. " "No se puede construir el RIDE.")
    tipo_id_corto = TIPO_ID_SRI_A_CORTO.get(tipo_id_sri)
    if tipo_id_corto is None:
        raise APIError(f"Tipo de identificación SRI '{tipo_id_sri}' no reconocido. " f"Válidos: {list(TIPO_ID_SRI_A_CORTO.keys())}")

    # --- Forma de pago (del payload: ya mapeado a 01/20 por la lógica SRI) ---
    pagos_payload = payload_sri.get("pagos") or []
    if not pagos_payload:
        raise APIError("El payload no trae formas de pago. No se puede construir el RIDE.")
    pagos_list = []
    for p in pagos_payload:
        try:
            descri_sri_pago = MAPEO_FORMA_PAGO_SRI[forma_pago["fortipo"]]["leyenda"]
        except Exception:
            raise APIError(f"Forma de pago {forma_pago['fortipo']} no encontradaa")

        pagos_list.append(
            {
                "forma_pago": descri_sri_pago,
                "total": float(p.get("total", 0) or 0),
                "plazo": p.get("plazo", "") or "",
                "unidad_tiempo": p.get("unidad_tiempo", "") or "",
            }
        )

    # --- Info adicional: se excluye "RUC Proveedor" (no es dato del RIDE) ---
    info_list = [{"nombre": i.get("nombre", ""), "valor": i.get("valor", "")} for i in payload_sri.get("info_adicional", []) if i.get("nombre", "") != "RUC Proveedor"]
    # Si no hay info del payload, se usa pedinfoadicional crudo (sin inventar nada)
    if not info_list:
        info_list = [{"nombre": r["pedclave"] or "", "valor": r["pedvalor"] or ""} for r in (info_adicional_rows or [])]
    # Observación (peddetalle) siempre viene de la cabecera
    if cabecera.get("peddetalle") and str(cabecera["peddetalle"]).strip():
        info_list.append({"nombre": "Observación", "valor": str(cabecera["peddetalle"]).strip()})

    return {
        "numero_proforma": cabecera["pednumped"],
        "info_empresa": {
            "razon_social": (empresa.get("ciasrirazon") or empresa.get("ciadescri") or "").strip(),
            "ruc": (empresa.get("ciaruc") or "").strip(),
            "dir_matriz": ((empresa.get("ciasridirmatriz") or empresa.get("ciadirec") or "").strip()),
            "dir_sucursal": (empresa.get("ciadirec") or "").strip(),
            "obligado_contabilidad": obligado,
            "logo": logo_bytes,
        },
        "info_cliente": {
            "razon_social": info_fac.get("razon_social_comprador", ""),
            "identificacion": info_fac.get("identificacion_comprador", ""),
            "tipo_identificacion": tipo_id_corto,
            "direccion": (cliente.get("clidirec") or "").strip(),
        },
        "info_proforma": {
            "fecha_emision": fmt(cabecera.get("pedfecemi")),
            "fecha_vencimiento": fmt(cabecera.get("pedfecven")),
            "estado": (cabecera.get("pedstatus") or "").strip(),
            "moneda": (cabecera.get("moncodigo") or "").strip(),
            "direccion_entrega": (cabecera.get("peddirent") or "").strip(),
            "contacto": (cabecera.get("nomcontacto") or "").strip(),
            "telefono": (cabecera.get("contelef") or "").strip(),
        },
        "detalles": det_list,
        "totales": {
            "subtotal_0": round(subtotal_0, 2),
            "subtotal_5": round(subtotal_5, 2),
            "subtotal_15": round(subtotal_15, 2),
            "subtotal_no_objeto": 0.0,
            "subtotal_exento": 0.0,
            "subtotal_sin_impuestos": round(float(info_fac.get("total_sin_impuestos", 0) or 0), 2),
            "descuento": round(float(info_fac.get("total_descuento", 0) or 0), 2),
            "iva_5": round(iva_5, 2),
            "iva_15": round(iva_15, 2),
            "total": round(float(info_fac.get("importe_total", 0) or 0), 2),
        },
        "pagos": pagos_list,
        "info_adicional": info_list,
    }
