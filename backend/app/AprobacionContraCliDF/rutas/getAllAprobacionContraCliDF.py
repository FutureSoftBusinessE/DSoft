from flask import jsonify, request
from flask_jwt_extended import get_jwt, jwt_required
from sqlalchemy import text

from app.AprobacionContraCliDF import bp
from app.Clases.FILTER_VALUE_TYPE import FILTER_VALUE_TYPE
from app.db import get_session
from app.extensions import db
from app.utils.build_paginated_query import build_paginated_query


@bp.route("/getAllAprobacionContraCliDF", methods=["POST"])
@jwt_required()
def getAllAprobacionContraCliDF():
    claims = get_jwt()
    clicianonBD = claims["seleccion"]["clicianonBD"]
    sCodCia = str(claims["seleccion"]["cliciaciacodigo"]).strip()[:2]

    data = request.get_json()
    page = int(data.get("page", 1))
    per_page = int(data.get("perPage", 10))
    filters = data.get("filters", {})

    db.session = get_session(clicianonBD)
    engine = db.session.bind
    with engine.connect() as connection:
        with connection.begin():
            allowed_columns = [
                {"concodcontrato": FILTER_VALUE_TYPE.STRING},
                {"clicodigo": FILTER_VALUE_TYPE.STRING},
                {"clinombre": FILTER_VALUE_TYPE.STRING},
                {"condescri": FILTER_VALUE_TYPE.STRING},
                {"constatus": FILTER_VALUE_TYPE.STRING},
                {"concodrenovado": FILTER_VALUE_TYPE.STRING},
            ]

            base_query = f"""
            SELECT
                c.concodcontrato,
                c.condescri,
                c.clicodigo,
                c.clicodigoFac,
                cl.clinombre,
                c.concodigo,
                c.constatus,
                c.concodorigen,
                ISNULL(ren.concodcontrato, '') AS concodrenovado,
                CONVERT(varchar, c.confecinicio, 23) AS confecinicio,
                CONVERT(varchar, c.confecfin, 23) AS confecfin,
                c.confrecuencia,
                c.convalor
            FROM cxcccontratos c
            INNER JOIN cxcmcli cl
                ON c.ciacodigo = cl.ciacodigo AND c.clicodigo = cl.clicodigo
            OUTER APPLY (
                SELECT TOP 1 r.concodcontrato
                FROM cxcccontratos r
                WHERE r.ciacodigo = c.ciacodigo
                  AND r.concodorigen = c.concodcontrato
                  AND r.constatus <> 'N'
                ORDER BY r.confecisys DESC, r.conhorisys DESC
            ) ren
            WHERE c.ciacodigo = '{sCodCia}'
              AND c.constatus <> 'N'
            """

            final_query, params = build_paginated_query(
                base_query=base_query,
                order_by=[
                    "confecinicio DESC",
                ],
                filters=filters,
                page=page,
                per_page=per_page,
                allowed_columns=allowed_columns,
            )

            result = connection.execute(text(final_query), params).mappings().fetchall()
            total_records = result[0]["total"] if result else 0

            all_contratos_result = []
            for row in result:
                row_dict = dict(row)
                if "total" in row_dict:
                    del row_dict["total"]
                row_dict["convalor"] = float(row_dict.get("convalor", 0.0))
                all_contratos_result.append(row_dict)

    return (
        jsonify(
            {
                "data": all_contratos_result,
                "total": total_records,
                "page": page,
                "per_page": per_page,
                "total_pages": (total_records + per_page - 1) // per_page,
            }
        ),
        200,
    )
