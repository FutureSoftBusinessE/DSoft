from datetime import datetime

from flask import request
from flask_jwt_extended import get_jwt, jwt_required
from sqlalchemy import text

from app.AprobacionContraCliDF import bp
from app.db import get_session
from app.extensions import db
from error_handling import ValidationError, api_endpoint


@bp.route("/activarContraCliDF", methods=["POST"])
@jwt_required()
@api_endpoint
def activarContraCliDF():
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
    ui_fecmsys = str(data.get("confecmsys") or "").strip().split(" ")[0]
    ui_hormsys = str(data.get("conhormsys") or "").strip().split(" ")[-1]

    if not concodcontrato:
        raise ValidationError("Debe proporcionar el Código de Contrato a activar.")

    db.session = get_session(clicianonBD)
    engine = db.session.bind
    with engine.connect() as connection:
        with connection.begin():
            # 1. Verificar existencia, estado PENDIENTE y concurrencia
            cab = (
                connection.execute(
                    text(
                        """
                        SELECT
                            constatus,
                            confecinicio,
                            confecfin,
                            CONVERT(varchar, confecmsys, 23) AS db_fecmsys,
                            CONVERT(varchar, conhormsys, 108) AS db_hormsys
                        FROM cxcccontratos
                        WHERE ciacodigo = :cia AND concodcontrato = :con
                        """
                    ),
                    {"cia": sCodCia, "con": concodcontrato},
                )
                .mappings()
                .fetchone()
            )
            if not cab:
                raise ValidationError(f"El Contrato '{concodcontrato}' no existe o pertenece a otra compañía.")
            if cab["constatus"] != "P":
                raise ValidationError(f"El Contrato '{concodcontrato}' no se encuentra en estado PENDIENTE.")

            db_fecmsys = str(cab["db_fecmsys"] or "").strip()
            db_hormsys = str(cab["db_hormsys"] or "").strip()
            if ui_fecmsys and ui_hormsys:
                if ui_fecmsys != db_fecmsys or ui_hormsys != db_hormsys:
                    raise ValidationError("El contrato fue modificado por otro usuario. Recargue la pantalla antes de activar.")

            if cab["confecinicio"] and cab["confecfin"]:
                if cab["confecfin"] < cab["confecinicio"]:
                    raise ValidationError("La fecha de fin del contrato no puede ser menor a la fecha de inicio.")

            # 2. Verificar integridad de tablas hijas antes de activar
            cnt_servicios = connection.execute(
                text(
                    """
                    SELECT COUNT(1)
                    FROM cxctcontratos
                    WHERE ciacodigo = :cia AND concodcontrato = :con
                    """
                ),
                {"cia": sCodCia, "con": concodcontrato},
            ).scalar()
            if not cnt_servicios or cnt_servicios == 0:
                raise ValidationError("No se puede activar un contrato sin detalle de servicios.")

            cnt_periodos = connection.execute(
                text(
                    """
                    SELECT COUNT(1)
                    FROM cxctcontratosperiodos
                    WHERE ciacodigo = :cia AND concodcontrato = :con
                    """
                ),
                {"cia": sCodCia, "con": concodcontrato},
            ).scalar()
            if not cnt_periodos or cnt_periodos == 0:
                raise ValidationError("No se puede activar un contrato sin períodos de facturación generados.")

            audit_params = {
                "cia": sCodCia,
                "con": concodcontrato,
                "fecmsys": fecha_pura,
                "hormsys": hora_pura,
                "usumsys": sUsuario,
                "estmsys": sNomEst,
            }

            # 3. Activación atómica en las 3 tablas (P -> A)
            connection.execute(
                text(
                    """
                    UPDATE cxcccontratos SET
                        constatus = 'A',
                        confecmsys = :fecmsys,
                        conhormsys = :hormsys,
                        conusumsys = :usumsys,
                        conestmsys = :estmsys
                    WHERE ciacodigo = :cia
                      AND concodcontrato = :con
                      AND constatus = 'P'
                    """
                ),
                audit_params,
            )

            connection.execute(
                text(
                    """
                    UPDATE cxctcontratos SET
                        constatus = 'A',
                        confecmsys = :fecmsys,
                        conhormsys = :hormsys,
                        conusumsys = :usumsys,
                        conestmsys = :estmsys
                    WHERE ciacodigo = :cia AND concodcontrato = :con
                    """
                ),
                audit_params,
            )

            connection.execute(
                text(
                    """
                    UPDATE cxctcontratosperiodos SET
                        constatus = 'A',
                        confecmsys = :fecmsys,
                        conhormsys = :hormsys,
                        conusumsys = :usumsys,
                        conestmsys = :estmsys
                    WHERE ciacodigo = :cia AND concodcontrato = :con
                    """
                ),
                audit_params,
            )

    return {"data": f"Contrato {concodcontrato} activado exitosamente."}
