from flask import Blueprint

bp = Blueprint("AprobacionContraCliDF", __name__)

from app.AprobacionContraCliDF.rutas import (  # noqa: E402, F401
    activarContraCliDF,
    getAllAprobacionContraCliDF,
    renovarContraCliDF,
)
