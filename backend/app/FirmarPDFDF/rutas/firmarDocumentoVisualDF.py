import io
import os
import json
import tempfile
import qrcode
from datetime import datetime
from flask import request, send_file, jsonify, make_response

from flask_jwt_extended import jwt_required, get_jwt
from sqlalchemy import text
from app.db import get_session
from app.extensions import db
from services.encrip_desencrip import desencriptar

from PIL import Image, ImageDraw, ImageFont
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.sign import signers, fields
from pyhanko.pdf_utils.images import PdfImage
from pyhanko.stamp import StaticStampStyle
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.backends import default_backend
from cryptography.x509.oid import NameOID
from app.FirmarPDFDF import bp
from error_handling import APIError

SIGNATURE_WIDTH_PT = 200.0
SIGNATURE_HEIGHT_PT = 48.0


def error_response(msg, status=400):
    return make_response(jsonify({"success": False, "message": msg}), status)


def generar_sello_grafico(nombres, output_path, rotate_deg=0):
    # 1. Dimensiones base (Escala de alta resolución 500x120 -> Equivale a 200x48 pt)
    img_w = 500
    img_h = 120
    base_img = Image.new("RGB", (img_w, img_h), "white")
    draw = ImageDraw.Draw(base_img)

    # 2. Generar el código QR (border=0 elimina el margen blanco)
    qr_data = f"Firmado electrónicamente por:\n{nombres}\n" f"Fecha: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"
    qr = qrcode.QRCode(version=1, box_size=10, border=0)
    qr.add_data(qr_data)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="black", back_color="white").convert("RGB")

    # Redimensionar el QR para que ocupe exactamente todo el alto del lienzo
    qr_img = qr_img.resize((img_h, img_h), Image.LANCZOS)

    # Pegar el QR en la esquina superior izquierda
    base_img.paste(qr_img, (0, 0))

    # 3. Fuentes (Tipografía Courier/Monoespaciada)
    try:
        if os.name == "nt":  # Windows
            font_small = ImageFont.truetype("cour.ttf", 12)
            font_large = ImageFont.truetype("courbd.ttf", 18)
        else:  # Linux/Mac
            font_small = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf", 12)
            font_large = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf", 18)
    except Exception:
        font_small = ImageFont.load_default()
        font_large = ImageFont.load_default()

    # 4. Posicionamiento X (Alineado a la derecha del QR con padding)
    text_x = img_h + 15
    draw.text((text_x, 32), "Firmado electrónicamente por:", fill=(80, 80, 80), font=font_small)

    # 5. Procesar el Nombre Completo
    nombres_upper = str(nombres).upper().strip()
    parts = nombres_upper.split()

    if len(parts) >= 4:
        line1 = f"{parts[0]} {parts[1]}"
        line2 = " ".join(parts[2:])
    elif len(parts) == 3:
        line1 = f"{parts[0]} {parts[1]}"
        line2 = parts[2]
    else:
        line1 = nombres_upper
        line2 = ""

    text_color = (0, 0, 0)
    y_line1 = 55
    y_line2 = 80

    draw.text((text_x, y_line1), line1, fill=text_color, font=font_large)
    if line2:
        draw.text((text_x, y_line2), line2, fill=text_color, font=font_large)

    # Contrarrotar la imagen si la página PDF tiene /Rotate para que se lea derecha
    norm_rot = int(rotate_deg) % 360
    if norm_rot in (90, 180, 270):
        base_img = base_img.rotate(norm_rot, expand=True)

    # 6. Guardar la imagen final
    base_img.save(output_path, format="JPEG", quality=100)


def _get_inherited_page_attr(page_obj, key):
    curr = page_obj
    while curr is not None:
        if key in curr:
            val = curr[key]
            return val.get_object() if hasattr(val, "get_object") else val
        parent = curr.get("/Parent")
        curr = parent.get_object() if parent is not None and hasattr(parent, "get_object") else None
    return None


def _get_page_geometry(writer, page_index):
    """Obtiene (llx, lly, urx, ury, rotate, target_page) reales de la página."""
    target_page = page_index
    try:
        page_ref, _ = writer.find_page_for_modification(target_page)
    except Exception:
        target_page = 0
        page_ref, _ = writer.find_page_for_modification(0)

    page_obj = page_ref.get_object()
    box_arr = _get_inherited_page_attr(page_obj, "/CropBox")
    if not box_arr:
        box_arr = _get_inherited_page_attr(page_obj, "/MediaBox")

    if box_arr and len(box_arr) == 4:
        x0, y0, x1, y1 = [float(v) for v in box_arr]
        llx, urx = min(x0, x1), max(x0, x1)
        lly, ury = min(y0, y1), max(y0, y1)
    else:
        llx, lly, urx, ury = 0.0, 0.0, 595.0, 842.0

    rotate_val = _get_inherited_page_attr(page_obj, "/Rotate")
    rotate = int(rotate_val or 0) % 360
    if rotate not in (0, 90, 180, 270):
        rotate = 0

    return llx, lly, urx, ury, rotate, target_page


def _get_effective_stamp_size(vis_w, vis_h):
    """Escala proporcionalmente el sello si la página es menor a 200x48 pt."""
    w = SIGNATURE_WIDTH_PT
    h = SIGNATURE_HEIGHT_PT
    if vis_w > 0 and w > vis_w:
        ratio = vis_w / w
        w = vis_w
        h = h * ratio
    if vis_h > 0 and h > vis_h:
        ratio = vis_h / h
        h = vis_h
        w = w * ratio
    return w, h


def calcular_caja_firma(writer, item):
    """Calcula la caja PDF (x1, y1, x2, y2), página efectiva y rotación."""
    req_page = int(item.get("page", 0))
    llx, lly, urx, ury, rotate, target_page = _get_page_geometry(writer, req_page)

    raw_w = urx - llx
    raw_h = ury - lly
    vis_w, vis_h = (raw_h, raw_w) if rotate in (90, 270) else (raw_w, raw_h)
    stamp_w, stamp_h = _get_effective_stamp_size(vis_w, vis_h)

    x_pct = item.get("x_pct")
    y_pct = item.get("y_pct")

    if x_pct is not None and y_pct is not None:
        xp = max(0.0, min(float(x_pct), 1.0))
        yp = max(0.0, min(float(y_pct), 1.0))

        # Coordenadas visuales desde esquina superior izquierda con clamping
        vx1 = min(xp * vis_w, max(0.0, vis_w - stamp_w))
        vy1 = min(yp * vis_h, max(0.0, vis_h - stamp_h))
        vx2 = vx1 + stamp_w
        vy2 = vy1 + stamp_h

        # Transformación al espacio de usuario PDF según /Rotate
        if rotate == 0:
            x1, x2 = llx + vx1, llx + vx2
            y1, y2 = ury - vy2, ury - vy1
        elif rotate == 90:
            x1, x2 = llx + vy1, llx + vy2
            y1, y2 = lly + vx1, lly + vx2
        elif rotate == 180:
            x1, x2 = urx - vx2, urx - vx1
            y1, y2 = lly + vy1, lly + vy2
        else:  # 270
            x1, x2 = urx - vy2, urx - vy1
            y1, y2 = ury - vx2, ury - vx1
    else:
        # Compatibilidad con coordenadas absolutas x/y heredadas
        px = max(0.0, float(item.get("x", 100)))
        py = max(0.0, float(item.get("y", 100)))
        x1 = min(llx + px, max(llx, urx - stamp_w))
        y1 = min(lly + py, max(lly, ury - stamp_h))
        x2 = x1 + stamp_w
        y2 = y1 + stamp_h

    # Clamping final estricto dentro de los límites de la hoja
    x1 = max(llx, min(x1, urx))
    x2 = max(llx, min(x2, urx))
    y1 = max(lly, min(y1, ury))
    y2 = max(lly, min(y2, ury))

    box = (round(x1, 2), round(y1, 2), round(x2, 2), round(y2, 2))
    return box, target_page, rotate


@bp.route("/firmarDocumentoVisualDF", methods=["POST"])
@jwt_required()
def firmarDocumentoVisualDF():
    claims = get_jwt()
    clicianonBD = claims["seleccion"]["clicianonBD"]
    ciacodigo = claims["seleccion"]["cliciaciacodigo"]
    loccodigo = claims["localidad"]["loccodigo"]

    pdf_file = request.files.get("documento")
    p12_file = request.files.get("firma")
    password = request.form.get("password")

    # Soporte multipágina y compatibilidad con coordenada individual
    firmas_coords_raw = request.form.get("firmas_coords")
    coords_list = []

    if firmas_coords_raw:
        try:
            coords_list = json.loads(firmas_coords_raw)
        except Exception:
            coords_list = []

    if not coords_list:
        try:
            page = int(request.form.get("page", 0))
            x_pct_raw = request.form.get("x_pct")
            y_pct_raw = request.form.get("y_pct")
            item = {
                "page": page,
                "x": float(request.form.get("x", 100)),
                "y": float(request.form.get("y", 100)),
            }
            if x_pct_raw is not None and y_pct_raw is not None:
                item["x_pct"] = float(x_pct_raw)
                item["y_pct"] = float(y_pct_raw)
            coords_list = [item]
        except Exception as e:
            raise APIError(str(e))

    if not pdf_file:
        return error_response("Falta el Documento PDF.")

    p12_data = None
    db.session = get_session(clicianonBD)
    engine = db.session.bind

    with engine.connect() as connection:
        if not p12_file or not password:
            sql_cgb = text("SELECT locpathxml FROM cgblocal WHERE ciacodigo = :cia AND loccodigo = :loc")
            cgb_res = connection.execute(sql_cgb, {"cia": ciacodigo, "loc": loccodigo}).fetchone()
            if not cgb_res or not cgb_res[0]:
                return error_response("No existe una firma electrónica corporativa configurada en esta localidad.")

            sql_doc = text("SELECT documento, doc_datos_sensibles FROM gdocmdocumentos " "WHERE documentouuid = :uuid AND ciacodigo = :cia")
            doc_res = connection.execute(sql_doc, {"uuid": cgb_res[0], "cia": ciacodigo}).fetchone()

            if not doc_res or not doc_res[0] or not doc_res[1]:
                return error_response("El archivo de firma corporativa no se encuentra o está corrupto.")

            p12_data = doc_res[0]
            try:
                sensibles_str = doc_res[1].decode("utf-8")
                sensibles_json = desencriptar(sensibles_str)
                while sensibles_json and ord(sensibles_json[-1]) < 32:
                    sensibles_json = sensibles_json[:-1]
                datos_obj = json.loads(sensibles_json)
                password = datos_obj.get("clave_certificado", "")
            except Exception:
                return error_response("No se pudo descifrar la clave de la firma corporativa.")
        else:
            p12_data = p12_file.read()

    if not p12_data:
        return error_response("El archivo .p12 está vacío.")

    tmp_key_path = None
    tmp_cert_path = None
    tmp_pdf_path = None
    stamp_images_by_rot = {}

    try:
        try:
            private_key, certificate, _ = pkcs12.load_key_and_certificates(p12_data, password.encode("utf-8"), default_backend())
        except Exception:
            return error_response("La contraseña de la firma electrónica es incorrecta o el archivo P12 es inválido.")

        try:
            nombres = certificate.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value
        except Exception:
            nombres = "Firma Electrónica Autorizada"

        pem_key = private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        pem_cert = certificate.public_bytes(serialization.Encoding.PEM)

        with tempfile.NamedTemporaryFile(delete=False, suffix=".pem") as tmp_key:
            tmp_key.write(pem_key)
            tmp_key_path = tmp_key.name

        with tempfile.NamedTemporaryFile(delete=False, suffix=".pem") as tmp_cert:
            tmp_cert.write(pem_cert)
            tmp_cert_path = tmp_cert.name

        signer = signers.SimpleSigner.load(tmp_key_path, tmp_cert_path)

        pdf_file.seek(0)
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp_pdf:
            tmp_pdf.write(pdf_file.read())
            tmp_pdf_path = tmp_pdf.name

        for idx, item in enumerate(coords_list):
            with open(tmp_pdf_path, "r+b") as doc:
                w = IncrementalPdfFileWriter(doc, strict=False)
                box, target_page, page_rotate = calcular_caja_firma(w, item)

                if page_rotate not in stamp_images_by_rot:
                    with tempfile.NamedTemporaryFile(delete=False, suffix=".jpeg") as tmp_img:
                        generar_sello_grafico(nombres, tmp_img.name, rotate_deg=page_rotate)
                        stamp_images_by_rot[page_rotate] = tmp_img.name

                stamp_style = StaticStampStyle(
                    background=PdfImage(stamp_images_by_rot[page_rotate]),
                    border_width=0,
                )

                sig_field_name = f"Firma_DSOFT_{int(datetime.now().timestamp())}_{idx}"
                fields.append_signature_field(
                    w,
                    fields.SigFieldSpec(sig_field_name=sig_field_name, on_page=target_page, box=box),
                )

                meta = signers.PdfSignatureMetadata(field_name=sig_field_name)
                pdf_signer = signers.PdfSigner(signature_meta=meta, signer=signer, stamp_style=stamp_style)
                pdf_signer.sign_pdf(w, in_place=True)

        with open(tmp_pdf_path, "rb") as final_doc:
            final_bytes = final_doc.read()

        out_stream = io.BytesIO(final_bytes)
        out_stream.seek(0)
        safe_filename = getattr(pdf_file, "filename", "Documento_DSOFT.pdf")
        return send_file(
            out_stream,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"FIRMADO_EC_{safe_filename}",
        )

    except Exception as e:
        raise APIError(str(e))
    finally:
        temp_files = [tmp_key_path, tmp_cert_path, tmp_pdf_path] + list(stamp_images_by_rot.values())
        for tmp_file in temp_files:
            if tmp_file and os.path.exists(tmp_file):
                try:
                    os.remove(tmp_file)
                except Exception:
                    pass
