from datetime import datetime, timedelta

from flask import request
from flask_jwt_extended import get_jwt, jwt_required
from sqlalchemy import text

from app.AprobacionContraCliDF import bp
from app.db import get_session
from app.extensions import db
from error_handling import ValidationError, api_endpoint


@bp.route("/renovarContraCliDF", methods=["POST"])
@jwt_required()
@api_endpoint
def renovarContraCliDF():
    claims = get_jwt()
    clicianonBD = claims["seleccion"]["clicianonBD"]
    sCodCia = str(claims["seleccion"]["cliciaciacodigo"]).strip()[:2]
    sUsuario = str(claims.get("user", "WEB")).strip()[:10]
    sNomEst = str(request.headers.get("X-Forwarded-For", request.remote_addr) or "WEB").strip()[:50]

    now = datetime.now()
    fecha_pura = now.strftime("%Y-%m-%d 00:00:00")
    hora_pura = now.strftime("1900-01-01 %H:%M:%S")
    anio_actual = now.year
    anio_2_digitos = now.strftime("%y")

    data = request.get_json()
    concodorigen = str(data.get("concodorigen", "")).strip().upper()[:18]
    condescri = str(data.get("condescri", "")).strip().upper()[:250]
    confecinicio = str(data.get("confecinicio", "")).strip()[:10]
    confecfin = str(data.get("confecfin", "")).strip()[:10]
    confecfirma = str(data.get("confecfirma", "")).strip()[:10]
    confecinifac = str(data.get("confecinifac", "")).strip()[:10]

    servicios_ui = data.get("servicios", [])
    periodos_ui = data.get("periodos", [])

    if not concodorigen:
        raise ValidationError("Debe especificar el Contrato Origen a renovar.")
    if not confecinicio or not confecfin or not confecfirma or not confecinifac:
        raise ValidationError("Todas las fechas del contrato son obligatorias.")
    if not periodos_ui or len(periodos_ui) == 0:
        raise ValidationError("Debe generar los períodos a facturar antes de guardar la renovación.")

    try:
        dt_inicio = datetime.strptime(confecinicio, "%Y-%m-%d").date()
        dt_fin = datetime.strptime(confecfin, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError("Formato de fechas inválido. Use YYYY-MM-DD.")

    if dt_fin < dt_inicio:
        raise ValidationError("La Fecha de Fin no puede ser menor a la Fecha de Inicio.")

    db.session = get_session(clicianonBD)
    engine = db.session.bind
    with engine.connect() as connection:
        with connection.begin():
            # 1. Consultar contrato origen y validar estado (A o I)
            orig = (
                connection.execute(
                    text(
                        """
                        SELECT
                            concodcontrato, clicodigo, clicodigoFac, concodigo,
                            condescri, constatus, confrecuencia,
                            CONVERT(varchar, confecfin, 23) AS confecfin
                        FROM cxcccontratos
                        WHERE ciacodigo = :cia AND concodcontrato = :con
                        """
                    ),
                    {"cia": sCodCia, "con": concodorigen},
                )
                .mappings()
                .fetchone()
            )
            if not orig:
                raise ValidationError(f"El contrato origen '{concodorigen}' no existe.")
            if orig["constatus"] not in ("A", "I"):
                raise ValidationError("Solo se pueden renovar contratos en estado ACTIVO o INACTIVO.")

            # 2. Verificar que no exista ya una renovación vigente/pendiente
            ya_renovado = (
                connection.execute(
                    text(
                        """
                        SELECT TOP 1 concodcontrato
                        FROM cxcccontratos
                        WHERE ciacodigo = :cia
                          AND concodorigen = :origen
                          AND constatus <> 'N'
                        """
                    ),
                    {"cia": sCodCia, "origen": concodorigen},
                )
                .mappings()
                .fetchone()
            )
            if ya_renovado:
                raise ValidationError(f"El contrato '{concodorigen}' ya fue renovado mediante el contrato '{ya_renovado['concodcontrato']}'.")

            # 3. Validar continuidad estricta: confecinicio == orig.confecfin + 1 día
            dt_orig_fin = datetime.strptime(orig["confecfin"], "%Y-%m-%d").date()
            fecha_esperada = dt_orig_fin + timedelta(days=1)
            if dt_inicio != fecha_esperada:
                raise ValidationError(f"La Fecha de Inicio debe ser {fecha_esperada.strftime('%Y-%m-%d')} " f"(día siguiente al vencimiento del contrato origen).")

            # 4. Cargar servicios originales y validar que NO se agregue/quite nada ni cambien cantidades
            orig_servicios = (
                connection.execute(
                    text(
                        """
                        SELECT
                            consecuen, invcodigo, artcodigo, artdescri,
                            concantidad, convalor
                        FROM cxctcontratos
                        WHERE ciacodigo = :cia AND concodcontrato = :con
                        ORDER BY consecuen
                        """
                    ),
                    {"cia": sCodCia, "con": concodorigen},
                )
                .mappings()
                .fetchall()
            )
            if not orig_servicios:
                raise ValidationError("El contrato origen no posee detalle de servicios para renovar.")
            if len(servicios_ui) != len(orig_servicios):
                raise ValidationError("En una renovación no se pueden agregar ni eliminar servicios o productos.")

            servicios_renovados = []
            subtotal_mensual = 0.0
            for orig_item, ui_item in zip(orig_servicios, servicios_ui):
                ui_inv = str(ui_item.get("invcodigo", "")).strip().upper()[:2]
                ui_art = str(ui_item.get("artcodigo", "")).strip().upper()[:15]
                ui_cant = int(ui_item.get("concantidad", 0))

                orig_inv = str(orig_item["invcodigo"]).strip().upper()[:2]
                orig_art = str(orig_item["artcodigo"]).strip().upper()[:15]
                orig_cant = int(orig_item["concantidad"])

                if ui_inv != orig_inv or ui_art != orig_art:
                    raise ValidationError("En una renovación no se pueden cambiar los servicios o productos del contrato original.")
                if ui_cant != orig_cant:
                    raise ValidationError(f"No se permite modificar la cantidad del servicio '{orig_art}' en una renovación.")

                nuevo_precio = float(ui_item.get("convalor", 0.0))
                if nuevo_precio < 0:
                    raise ValidationError(f"El precio unitario del servicio '{orig_art}' no puede ser negativo.")

                nuevo_total = round(orig_cant * nuevo_precio, 2)
                subtotal_mensual += nuevo_total

                servicios_renovados.append(
                    {
                        "invcodigo": orig_inv,
                        "artcodigo": orig_art,
                        "artdescri": str(orig_item["artdescri"]).strip().upper()[:250],
                        "concantidad": orig_cant,
                        "convalor": round(nuevo_precio, 2),
                        "contotal": nuevo_total,
                    }
                )

            convalor_total = round(subtotal_mensual * len(periodos_ui), 2)

            # 5. Generar nuevo código nemotécnico (cgpdpto)
            seq_res = (
                connection.execute(
                    text(
                        """
                        SELECT dptonumsec
                        FROM cgpdpto
                        WHERE ciacodigo = :cia AND dptoanio = :anio
                          AND dptocodigo = 'CXC' AND doccodigo = 'CO'
                        """
                    ),
                    {"cia": sCodCia, "anio": anio_actual},
                )
                .mappings()
                .fetchone()
            )
            if not seq_res:
                raise ValidationError(f"No existe una secuencia configurada en cgpdpto para el año {anio_actual} (CXC-CO).")

            nuevo_secuencial = int(seq_res["dptonumsec"]) + 1
            secuencia_formateada = str(nuevo_secuencial).zfill(6)
            concodcontrato = f"COA{anio_2_digitos}{secuencia_formateada}01"

            check_exist = connection.execute(
                text(
                    """
                    SELECT concodcontrato
                    FROM cxcccontratos
                    WHERE ciacodigo = :cia AND concodcontrato = :con
                    """
                ),
                {"cia": sCodCia, "con": concodcontrato},
            ).fetchone()
            if check_exist:
                raise ValidationError(f"Error de colisión: El contrato '{concodcontrato}' ya existe en la base de datos.")

            # 6. Insertar cabecera de renovación en estado 'P'
            connection.execute(
                text(
                    """
                    INSERT INTO cxcccontratos (
                        ciacodigo, concodcontrato, condescri, clicodigo, concodigo,
                        constatus, confecinicio, confecfin, confecfirma, confecinifac,
                        confrecuencia, convalor, confecisys, conhorisys, conusuisys,
                        conestisys, confecmsys, conhormsys, conusumsys, conestmsys,
                        clicodigoFac, concodorigen
                    ) VALUES (
                        :ciacodigo, :concodcontrato, :condescri, :clicodigo, :concodigo,
                        'P', :confecinicio, :confecfin, :confecfirma, :confecinifac,
                        :confrecuencia, :convalor, :fecisys, :horisys, :usuisys,
                        :estisys, :fecmsys, :hormsys, :usumsys, :estmsys,
                        :clicodigoFac, :concodorigen
                    )
                    """
                ),
                {
                    "ciacodigo": sCodCia,
                    "concodcontrato": concodcontrato,
                    "condescri": condescri or str(orig["condescri"] or "").strip().upper()[:250],
                    "clicodigo": str(orig["clicodigo"]).strip().upper()[:6],
                    "clicodigoFac": str(orig["clicodigoFac"] or "").strip().upper()[:6],
                    "concodigo": str(orig["concodigo"]).strip().upper()[:3],
                    "confecinicio": confecinicio,
                    "confecfin": confecfin,
                    "confecfirma": confecfirma,
                    "confecinifac": confecinifac,
                    "confrecuencia": str(orig["confrecuencia"]).strip().upper()[:10],
                    "convalor": convalor_total,
                    "fecisys": fecha_pura,
                    "horisys": hora_pura,
                    "usuisys": sUsuario,
                    "estisys": sNomEst,
                    "fecmsys": fecha_pura,
                    "hormsys": hora_pura,
                    "usumsys": sUsuario,
                    "estmsys": sNomEst,
                    "concodorigen": concodorigen,
                },
            )

            # 7. Actualizar secuencial en cgpdpto
            connection.execute(
                text(
                    """
                    UPDATE cgpdpto SET dptonumsec = :nuevo
                    WHERE ciacodigo = :cia AND dptoanio = :anio
                      AND dptocodigo = 'CXC' AND doccodigo = 'CO'
                    """
                ),
                {"nuevo": nuevo_secuencial, "cia": sCodCia, "anio": anio_actual},
            )

            # 8. Insertar detalle de servicios en estado 'P'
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
            for index, item in enumerate(servicios_renovados, start=1):
                connection.execute(
                    insert_detalle,
                    {
                        "ciacodigo": sCodCia,
                        "concodcontrato": concodcontrato,
                        "consecuen": index,
                        "invcodigo": item["invcodigo"],
                        "artcodigo": item["artcodigo"],
                        "artdescri": item["artdescri"],
                        "concantidad": item["concantidad"],
                        "convalor": item["convalor"],
                        "contotal": item["contotal"],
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

            # 9. Insertar períodos en estado 'P'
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
            for index, per in enumerate(periodos_ui, start=1):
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

    return {
        "data": f"Renovación {concodcontrato} generada en estado PENDIENTE exitosamente.",
        "concodcontrato": concodcontrato,
    }
