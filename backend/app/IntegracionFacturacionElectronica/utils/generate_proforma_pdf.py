# fmt: off
# flake8: noqa

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether, Image
)
from io import BytesIO
import base64


def _logo_to_stream(logo_data):
    """Acepta bytes (pyodbc image) o base64 str. Devuelve BytesIO o None."""
    if not logo_data:
        return None
    try:
        if isinstance(logo_data, (bytes, bytearray, memoryview)):
            return BytesIO(bytes(logo_data))
        return BytesIO(base64.b64decode(logo_data))
    except Exception:
        return None


def generate_proforma_pdf(proforma_data: dict) -> tuple:
    """
    Genera el PDF de PROFORMA en memoria (BytesIO, sin tocar disco).
    Retorna (pdf_bytes, error_msg, detalle_error_dict).
    """
    try:
        buffer = BytesIO()

        empresa = proforma_data.get("info_empresa", {})
        cliente = proforma_data.get("info_cliente", {})
        info = proforma_data.get("info_proforma", {})
        detalles = proforma_data.get("detalles", [])
        totales = proforma_data.get("totales", {})
        pagos = proforma_data.get("pagos", [])
        info_adicional = proforma_data.get("info_adicional", [])
        numero_proforma = proforma_data.get("numero_proforma", "PROFORMA")

        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=15 * mm,
            leftMargin=15 * mm,
            topMargin=15 * mm,
            bottomMargin=15 * mm,
            title=numero_proforma,
            author=empresa.get("razon_social", ""),
        )

        styles = getSampleStyleSheet()
        elements = []

        # ===== Estilos =====
        style_logo = ParagraphStyle('Logo', fontSize=16, bold=True, alignment=1)
        style_title = ParagraphStyle('Title', fontSize=12, spaceAfter=2 * mm, bold=True)
        style_normal = ParagraphStyle('Normal', fontSize=8, leading=10)
        style_bold = ParagraphStyle('Bold', fontSize=8, bold=True, leading=10)
        style_small = ParagraphStyle('Small', fontSize=7, leading=9)
        style_aviso = ParagraphStyle(
            'Aviso', fontSize=7, leading=9, textColor=colors.red, alignment=1
        )
        style_table_header = ParagraphStyle(
            'TableHeader', fontSize=7, bold=True, alignment=1
        )
        style_table_cell = ParagraphStyle('TableCell', fontSize=7)
        style_table_cell_right = ParagraphStyle(
            'TableCellRight', fontSize=7, alignment=2
        )

        # ========== 1. ENCABEZADO (90 + 90 = 180mm) ==========
        razon_social = empresa.get("razon_social", "")
        ruc = empresa.get("ruc", "")
        dir_matriz = empresa.get("dir_matriz", "")
        dir_sucursal = empresa.get("dir_sucursal", "")
        obligado = empresa.get("obligado_contabilidad", "")

        emisor_data = [
            [Paragraph(f"<b>{razon_social}</b>", style_normal)],
            [Paragraph(f"Dir Matriz: {dir_matriz}", style_small)],
            [Paragraph(f"Dir Sucursal: {dir_sucursal}", style_small)],
            [Spacer(1, 2 * mm)],
            [Paragraph(f"OBLIGADO A LLEVAR CONTABILIDAD: {obligado}", style_small)],
        ]
        t_emisor_inner = Table(emisor_data, colWidths=[82 * mm])

        fecha_emision = info.get("fecha_emision", "")
        fecha_vencimiento = info.get("fecha_vencimiento", "")
        estado_raw = str(info.get("estado", "")).upper()
        estado_txt = {"P": "PENDIENTE", "C": "CERRADA", "A": "ANULADA"}.get(
            estado_raw, estado_raw
        )
        moneda_raw = info.get("moneda", "D")
        moneda_txt = {"D": "DÓLARES", "S": "SUCRES"}.get(moneda_raw, moneda_raw)

        right_data = [
            [Paragraph(f"R.U.C.: {ruc}", style_bold)],
            [Paragraph("PROFORMA", style_title)],
            [Paragraph(f"Nº.: {numero_proforma}", style_normal)],
            [Paragraph("FECHA DE EMISIÓN:", style_small)],
            [Paragraph(f"{fecha_emision}", style_small)],
            [Paragraph("VÁLIDA HASTA:", style_small)],
            [Paragraph(f"{fecha_vencimiento}", style_small)],
            [Paragraph(f"Estado: {estado_txt}", style_small)],
            [Paragraph(f"Moneda: {moneda_txt}", style_small)],
            [Spacer(1, 2 * mm)],
            [Paragraph("DOCUMENTO NO VÁLIDO COMO FACTURA", style_aviso)],
        ]
        t_right_inner = Table(right_data, colWidths=[82 * mm])

        # Logo
        logo_stream = _logo_to_stream(empresa.get("logo"))
        if logo_stream:
            try:
                logo_element = Image(
                    logo_stream, width=70 * mm, height=30 * mm, kind='proportional'
                )
            except Exception as e:
                print(f"Error renderizando logo: {e}")
                logo_element = Paragraph(f"<b>{razon_social}</b>", style_logo)
        else:
            logo_element = Paragraph(f"<b>{razon_social}</b>", style_logo)

        header_data = [
            [logo_element, t_right_inner],
            [t_emisor_inner, ""],
        ]
        t_header = Table(header_data, colWidths=[90 * mm, 90 * mm])
        t_header.setStyle(TableStyle([
            ('SPAN', (1, 0), (1, 1)),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('ALIGN', (0, 0), (0, 0), 'CENTER'),

            ('BOX', (0, 1), (0, 1), 0.5, colors.black),
            ('TOPPADDING', (0, 1), (0, 1), 4),
            ('BOTTOMPADDING', (0, 1), (0, 1), 4),
            ('LEFTPADDING', (0, 1), (0, 1), 4),
            ('RIGHTPADDING', (0, 1), (0, 1), 4),

            ('BOX', (1, 0), (1, 1), 0.5, colors.black),
            ('TOPPADDING', (1, 0), (1, 1), 4),
            ('BOTTOMPADDING', (1, 0), (1, 1), 15),
            ('LEFTPADDING', (1, 0), (1, 1), 4),
            ('RIGHTPADDING', (1, 0), (1, 1), 4),

            ('BOTTOMPADDING', (0, 0), (0, 0), 10 * mm),
        ]))
        elements.append(t_header)
        elements.append(Spacer(1, 3 * mm))

        # ========== 2. DATOS DEL CLIENTE (120 + 60 = 180mm) ==========
        razon_cliente = cliente.get("razon_social", "")
        identificacion = cliente.get("identificacion", "")
        tipo_id_raw = cliente.get("tipo_identificacion", "O")
        tipo_id_label = {
            "R": "RUC", "C": "C.I.", "P": "Pasaporte", "O": "Identificación"
        }.get(tipo_id_raw, "Identificación")
        dir_entrega = info.get("direccion_entrega", "")
        contacto = info.get("contacto", "")
        telefono = info.get("telefono", "")

        comp_data = [
            [Paragraph(f"Razón Social / Nombres: {razon_cliente}", style_normal),
             Paragraph(f"{tipo_id_label}: {identificacion}", style_normal)],
            [Paragraph(f"Fecha Emisión: {fecha_emision}", style_normal),
             Paragraph(f"Válida hasta: {fecha_vencimiento}", style_normal)],
            [Paragraph(f"Dir. Entrega: {dir_entrega}", style_normal),
             Paragraph(f"Contacto: {contacto} {telefono}".strip(), style_normal)],
        ]
        t_cliente = Table(comp_data, colWidths=[120 * mm, 60 * mm])
        t_cliente.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.black),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ]))
        elements.append(t_cliente)
        elements.append(Spacer(1, 3 * mm))

        # ========== 3. DETALLES (25+15+65+25+20+30 = 180mm) ==========
        headers = [
            "Cod. Principal", "Cantidad", "Descripción",
            "Precio Unitario", "Descuento", "Precio Total",
        ]
        detalle_data = [[Paragraph(h, style_table_header) for h in headers]]

        for det in (detalles or []):
            detalle_data.append([
                Paragraph(str(det.get("codigo_principal", "")), style_table_cell),
                Paragraph(f"{float(det.get('cantidad', 0)):.2f}", style_table_cell),
                Paragraph(str(det.get("descripcion", "")), style_table_cell),
                Paragraph(
                    f"{float(det.get('precio_unitario', 0)):.6f}",
                    style_table_cell_right,
                ),
                Paragraph(
                    f"{float(det.get('descuento', 0)):.2f}",
                    style_table_cell_right,
                ),
                Paragraph(
                    f"{float(det.get('precio_total_sin_impuesto', 0)):.2f}",
                    style_table_cell_right,
                ),
            ])

        col_widths = [25 * mm, 15 * mm, 65 * mm, 25 * mm, 20 * mm, 30 * mm]
        table_detalles = Table(detalle_data, colWidths=col_widths, repeatRows=1)
        table_detalles.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.black),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.black),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ]))
        elements.append(table_detalles)
        elements.append(Spacer(1, 3 * mm))

        # ========== 4. INFERIOR (102 + 3 + 75 = 180mm) ==========

        # 4.1 Info adicional
        info_data = [[Paragraph("Información Adicional", style_table_header), ""]]
        for item in (info_adicional or []):
            info_data.append([
                Paragraph(str(item.get("nombre", "")), style_table_cell),
                Paragraph(str(item.get("valor", "")), style_table_cell),
            ])
        if len(info_data) == 1:
            info_data.append([Paragraph("Ninguna", style_table_cell), ""])

        t_info = Table(info_data, colWidths=[40 * mm, 62 * mm])
        t_info.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.black),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.black),
            ('SPAN', (0, 0), (1, 0)),
        ]))

        # 4.2 Formas de pago
        pago_headers = ["Forma de pago", "Valor", "Plazo", "Tiempo"]
        pago_data = [[Paragraph(h, style_table_header) for h in pago_headers]]
        for pago in (pagos or []):
            pago_data.append([
                Paragraph(str(pago.get("forma_pago", "")), style_table_cell),
                Paragraph(
                    f"{float(pago.get('total', 0)):.2f}", style_table_cell_right
                ),
                Paragraph(str(pago.get("plazo", "")), style_table_cell),
                Paragraph(str(pago.get("unidad_tiempo", "")), style_table_cell),
            ])
        if len(pago_data) == 1:
            pago_data.append(
                [Paragraph("Sin pagos registrados", style_table_cell), "", "", ""]
            )

        t_pagos = Table(pago_data, colWidths=[42 * mm, 20 * mm, 20 * mm, 20 * mm])
        t_pagos.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.black),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.black),
        ]))

        left_bottom = Table([[t_info], [Spacer(1, 3 * mm)], [t_pagos]], colWidths=[102 * mm])
        left_bottom.setStyle(TableStyle([
            ('LEFTPADDING', (0, 0), (-1, -1), 0),
            ('RIGHTPADDING', (0, 0), (-1, -1), 0),
            ('TOPPADDING', (0, 0), (-1, -1), 0),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 0),
        ]))

        # 4.3 Totales (proforma: sin ICE ni propina)
        subtotal_0 = float(totales.get("subtotal_0", 0))
        subtotal_5 = float(totales.get("subtotal_5", 0))
        subtotal_15 = float(totales.get("subtotal_15", 0))
        subtotal_no_obj = float(totales.get("subtotal_no_objeto", 0))
        subtotal_exento = float(totales.get("subtotal_exento", 0))
        subtotal_sin_imp = float(totales.get("subtotal_sin_impuestos", 0))
        descuento = float(totales.get("descuento", 0))
        iva_5 = float(totales.get("iva_5", 0))
        iva_15 = float(totales.get("iva_15", 0))
        total = float(totales.get("total", 0))

        totales_data = [
            [Paragraph("SUBTOTAL 5%", style_small),
             Paragraph(f"{subtotal_5:.2f}", style_table_cell_right)],
            [Paragraph("SUBTOTAL 15%", style_small),
             Paragraph(f"{subtotal_15:.2f}", style_table_cell_right)],
            [Paragraph("SUBTOTAL 0%", style_small),
             Paragraph(f"{subtotal_0:.2f}", style_table_cell_right)],
            [Paragraph("SUBTOTAL No objeto de IVA", style_small),
             Paragraph(f"{subtotal_no_obj:.2f}", style_table_cell_right)],
            [Paragraph("SUBTOTAL Exento de IVA", style_small),
             Paragraph(f"{subtotal_exento:.2f}", style_table_cell_right)],
            [Paragraph("SUBTOTAL SIN IMPUESTOS", style_small),
             Paragraph(f"{subtotal_sin_imp:.2f}", style_table_cell_right)],
            [Paragraph("DESCUENTO", style_small),
             Paragraph(f"{descuento:.2f}", style_table_cell_right)],
            [Paragraph("IVA 5%", style_small),
             Paragraph(f"{iva_5:.2f}", style_table_cell_right)],
            [Paragraph("IVA 15%", style_small),
             Paragraph(f"{iva_15:.2f}", style_table_cell_right)],
            [Paragraph("<b>VALOR TOTAL</b>", style_normal),
             Paragraph(f"<b>{total:.2f}</b>", style_table_cell_right)],
        ]

        t_totales = Table(totales_data, colWidths=[50 * mm, 25 * mm])
        t_totales.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.black),
            ('GRID', (0, 0), (-1, -1), 0.5, colors.black),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ]))

        t_bottom = Table(
            [[left_bottom, "", t_totales]],
            colWidths=[102 * mm, 3 * mm, 75 * mm],
        )
        t_bottom.setStyle(TableStyle([
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('LEFTPADDING', (0, 0), (-1, -1), 0),
            ('RIGHTPADDING', (0, 0), (-1, -1), 0),
            ('TOPPADDING', (0, 0), (-1, -1), 0),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 0),
        ]))
        elements.append(KeepTogether(t_bottom))

        # ===== Build (en memoria) =====
        doc.build(elements)
        pdf_bytes = buffer.getvalue()
        buffer.close()

        return pdf_bytes, None, None

    except Exception as e:
        return None, f"Error al generar PROFORMA PDF: {str(e)}", {
            "error": "ERROR_PROFORMA_PDF",
            "detalle_tecnico": str(e),
        }
