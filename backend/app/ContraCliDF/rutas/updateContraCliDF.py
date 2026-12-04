from datetime import datetime

from flask import request
from flask_jwt_extended import get_jwt, jwt_required
from sqlalchemy import text

from app.ContraCliDF import bp
from app.db import get_session
from app.extensions import db
from error_handling import ValidationError, api_endpoint


@bp.route("/updateContraCliDF", methods=["POST"])
@jwt_required()
@api_endpoint
def updateContraCliDF():
    claims = get_jwt()
    clicianonBD = claims["seleccion"]["clicianonBD"]
    sCodCia = str(claims["seleccion"]["cliciaciacodigo"]).strip()[:2]
    sUsuario = str(claims.get("user", "WEB")).strip()[:10]
    sNomEst = str(request.headers.get("X-Forwarded-For", request.remote_addr) or "WEB").strip()[:50]

    now = datetime.now()
    fecha_pura = now.strftime("%Y-%m-%d 00:00:00")
    hora_pura = now.strftime("1900-01-01 %H:%M:%S")

    data = request.get_json()
    concodcontrato = str(data.get("concodcontrato", "")).strip().upper()[:18]
    clicodigo = str(data.get("clicodigo", "")).strip().upper()[:6]
    clicodigoFac = str(data.get("clicodigoFac", "")).strip().upper()[:6]
    concodigo = str(data.get("concodigo", "")).strip().upper()[:3]
    condescri = str(data.get("condescri", "")).strip().upper()[:250]
    confecinicio = data.get("confecinicio")
    confecfin = data.get("confecfin")
    confecfirma = data.get("confecfirma")
    confecinifac = data.get("confecinifac")
    confrecuencia = str(data.get("confrecuencia", "MENSUAL")).strip().upper()[:10]
    convalor = float(data.get("convalor", 0.0))

    # Datos de concurrencia enviados desde el UI
    ui_fecmsys = str(data.get("confecmsys") or "").strip().split(" ")[0]
    ui_hormsys = str(data.get("conhormsys") or "").strip().split(" ")[-1]

    servicios = data.get("servicios", [])
    periodos = data.get("periodos", [])

    if not concodcontrato:
        raise ValidationError("El Código de Contrato es requerido para la actualización.")
    if not clicodigo or not concodigo:
        raise ValidationError("Cliente y Tipo de Contrato son obligatorios.")
    if not confecinicio or not confecfin:
        raise ValidationError("Las fechas de Inicio y Fin del contrato son obligatorias.")
    if not servicios or len(servicios) == 0:
        raise ValidationError("Debe ingresar al menos un Servicio para actualizar el Contrato.")
    if not periodos or len(periodos) == 0:
        raise ValidationError("Debe generar los períodos a facturar antes de actualizar.")

    db.session = get_session(clicianonBD)
    engine = db.session.bind
    with engine.connect() as connection:
        with connection.begin():
            # 1. Verificar existencia, estado PENDIENTE y control de concurrencia
            check_exist = text(
                """
                SELECT
                    constatus,
                    CONVERT(varchar, confecmsys, 23) AS db_fecmsys,
                    CONVERT(varchar, conhormsys, 108) AS db_hormsys
                FROM cxcccontratos
                WHERE ciacodigo = :ciacodigo AND concodcontrato = :concodcontrato
                """
            )
            exist = (
                connection.execute(
                    check_exist,
                    {"ciacodigo": sCodCia, "concodcontrato": concodcontrato},
                )
                .mappings()
                .fetchone()
            )
            if not exist:
                raise ValidationError(f"El Contrato '{concodcontrato}' no existe o pertenece a otra compañía.")
            if exist["constatus"] != "P":
                raise ValidationError("Solo se pueden modificar contratos en estado PENDIENTE, verifique.")

            db_fecmsys = str(exist["db_fecmsys"] or "").strip()
            db_hormsys = str(exist["db_hormsys"] or "").strip()
            if ui_fecmsys and ui_hormsys:
                if ui_fecmsys != db_fecmsys or ui_hormsys != db_hormsys:
                    raise ValidationError("El contrato fue modificado por otro usuario. Recargue la pantalla antes de guardar.")

            # 2. Validación defensiva: no debe tener facturas emitidas
            check_facturas = text(
                """
                SELECT facnumfac
                FROM facfac
                WHERE ciacodigo = :ciacodigo AND facnumref = :concodcontrato
                """
            )
            factura = (
                connection.execute(
                    check_facturas,
                    {"ciacodigo": sCodCia, "concodcontrato": concodcontrato},
                )
                .mappings()
                .fetchone()
            )
            if factura:
                raise ValidationError("No puede modificar el Contrato porque ya tiene Factura(s) emitida(s), verifique.")

            # ---------------------------------------------------------
            # 3. ACTUALIZACIÓN DE LA CABECERA (se mantiene en estado 'P')
            # ---------------------------------------------------------
            update_cabecera = text(
                """
                UPDATE cxcccontratos SET
                    clicodigo = :clicodigo,
                    clicodigoFac = :clicodigoFac,
                    condescri = :condescri,
                    concodigo = :concodigo,
                    confecinicio = :confecinicio,
                    confecfin = :confecfin,
                    confecfirma = :confecfirma,
                    confecinifac = :confecinifac,
                    confrecuencia = :confrecuencia,
                    convalor = :convalor,
                    confecmsys = :fecmsys,
                    conhormsys = :hormsys,
                    conusumsys = :usumsys,
                    conestmsys = :estmsys
                WHERE ciacodigo = :ciacodigo
                  AND concodcontrato = :concodcontrato
                  AND constatus = 'P'
                """
            )
            connection.execute(
                update_cabecera,
                {
                    "ciacodigo": sCodCia,
                    "concodcontrato": concodcontrato,
                    "clicodigo": clicodigo,
                    "clicodigoFac": clicodigoFac,
                    "condescri": condescri,
                    "concodigo": concodigo,
                    "confecinicio": confecinicio,
                    "confecfin": confecfin,
                    "confecfirma": confecfirma,
                    "confecinifac": confecinifac,
                    "confrecuencia": confrecuencia,
                    "convalor": convalor,
                    "fecmsys": fecha_pura,
                    "hormsys": hora_pura,
                    "usumsys": sUsuario,
                    "estmsys": sNomEst,
                },
            )

            # ---------------------------------------------------------
            # 4. ELIMINACIÓN DE DETALLE Y PERÍODOS (Delete & Re-Insert)
            # ---------------------------------------------------------
            connection.execute(
                text("DELETE FROM cxctcontratos WHERE ciacodigo = :ciacodigo AND concodcontrato = :concodcontrato"),
                {"ciacodigo": sCodCia, "concodcontrato": concodcontrato},
            )
            connection.execute(
                text("DELETE FROM cxctcontratosperiodos WHERE ciacodigo = :ciacodigo AND concodcontrato = :concodcontrato"),
                {"ciacodigo": sCodCia, "concodcontrato": concodcontrato},
            )

            # ---------------------------------------------------------
            # 5. RE-INSERCIÓN DEL DETALLE DE SERVICIOS -> Estado 'P'
            # ---------------------------------------------------------
            insert_detalle = text(
                """
                INSERT INTO cxctcontratos (
                    ciacodigo, concodcontrato, consecuen, constatus, invcodigo,
                    artcodigo, artdescri, concantidad, convalor, contotal,
                    confecisys, conhorisys, conusuisys, conestisys,
                    confecmsys, conhormsys, conusumsys, conestmsys
                ) VALUES (
                    :ciacodigo, :concodcontrato, :consecuen, 'P', :invcodigo,
                    :artcodigo, :artdescri, :concantidad, :convalor, :contotal,
                    :fecisys, :horisys, :usuisys, :estisys,
                    :fecmsys, :hormsys, :usumsys, :estmsys
                )
                """
            )
            for index, item in enumerate(servicios, start=1):
                connection.execute(
                    insert_detalle,
                    {
                        "ciacodigo": sCodCia,
                        "concodcontrato": concodcontrato,
                        "consecuen": index,
                        "invcodigo": str(item.get("invcodigo", "")).strip().upper()[:2],
                        "artcodigo": str(item.get("artcodigo", "")).strip().upper()[:15],
                        "artdescri": str(item.get("artdescri", "")).strip().upper()[:250],
                        "concantidad": int(item.get("concantidad", 1)),
                        "convalor": float(item.get("convalor", 0.0)),
                        "contotal": float(item.get("contotal", 0.0)),
                        "fecisys": fecha_pura,
                        "horisys": hora_pura,
                        "usuisys": sUsuario,
                        "estisys": sNomEst,
                        "fecmsys": fecha_pura,
                        "hormsys": hora_pura,
                        "usumsys": sUsuario,
                        "estmsys": sNomEst,
                    },
                )

            # ---------------------------------------------------------
            # 6. RE-INSERCIÓN DE LOS PERÍODOS A FACTURAR -> Estado 'P'
            # ---------------------------------------------------------
            insert_periodos = text(
                """
                INSERT INTO cxctcontratosperiodos (
                    ciacodigo, concodcontrato, consecuen, conmes, conanio, constatus,
                    confecisys, conhorisys, conusuisys, conestisys,
                    confecmsys, conhormsys, conusumsys, conestmsys
                ) VALUES (
                    :ciacodigo, :concodcontrato, :consecuen, :conmes, :conanio, 'P',
                    :fecisys, :horisys, :usuisys, :estisys,
                    :fecmsys, :hormsys, :usumsys, :estmsys
                )
                """
            )
            for index, per in enumerate(periodos, start=1):
                connection.execute(
                    insert_periodos,
                    {
                        "ciacodigo": sCodCia,
                        "concodcontrato": concodcontrato,
                        "consecuen": index,
                        "conmes": int(per.get("conmes", 0)),
                        "conanio": int(per.get("conanio", 0)),
                        "fecisys": fecha_pura,
                        "horisys": hora_pura,
                        "usuisys": sUsuario,
                        "estisys": sNomEst,
                        "fecmsys": fecha_pura,
                        "hormsys": hora_pura,
                        "usumsys": sUsuario,
                        "estmsys": sNomEst,
                    },
                )

    return {"data": "Contrato de Cliente actualizado exitosamente"}
