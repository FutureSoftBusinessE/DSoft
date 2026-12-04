/* eslint-disable no-unmodified-loop-condition */
import { useState, useContext, useEffect } from "react"
import Header from "../../../layouts/Header"
import BackIcon from "../../../components/BackIcon"
import { useNavigate, useLocation } from "react-router-dom"
import {
  Box,
  Paper,
  TextField,
  Tooltip,
  IconButton,
  Grid,
  Typography,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Alert,
} from "@mui/material"
import { createTheme, ThemeProvider } from "@mui/material/styles"
import { useQueryClient } from "@tanstack/react-query"
import CustomBackdrop from "../../../components/CustomBackdrop"
import { useMutation, useQuery, api, showWarning } from "../../../api"
import { GlobalContext } from "../../../contexts/GlobalContext"
import getIconComponent from "../../utils/getIconComponent"
import DeleteIcon from "@mui/icons-material/Delete"
import AutorenewIcon from "@mui/icons-material/Autorenew"
import ExpandMoreIcon from "@mui/icons-material/ExpandMore"
import AssignmentIcon from "@mui/icons-material/Assignment"
import ListAltIcon from "@mui/icons-material/ListAlt"
import DateRangeIcon from "@mui/icons-material/DateRange"
import { handlePrintContraCliPDF } from "../../ContraCliDF/utils/printContraCliHelper"

const theme = createTheme({
  palette: { primary: { main: "#196C87" }, secondary: { main: "#2E7D32" } },
})

const StyledRoot = {
  width: "100%",
  maxWidth: "1200px",
  margin: "0 auto",
  padding: "20px",
  backgroundColor: "#f5f7fa",
  borderRadius: "12px",
  boxShadow: "0 4px 20px rgba(0,0,0,0.1)",
}

const accordionStyles = {
  mb: 2,
  border: "1px solid",
  borderColor: "divider",
  borderRadius: "8px !important",
  boxShadow: "none",
  "&:before": { display: "none" },
}

const getTodayDate = () => new Date().toISOString().split("T")[0]

const parseLocalDate = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(y, m - 1, d)
}

const formatLocalDate = (dateObj) => {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, "0")
  const d = String(dateObj.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

const addDaysToDateStr = (dateStr, days) => {
  const dt = parseLocalDate(dateStr)
  dt.setDate(dt.getDate() + days)
  return formatLocalDate(dt)
}

const calcSuggestedEndDate = (origStartStr, origEndStr, newStartStr) => {
  const origStart = parseLocalDate(origStartStr)
  const origEnd = parseLocalDate(origEndStr)
  const diffDays = Math.max(1, Math.round((origEnd - origStart) / (1000 * 60 * 60 * 24)))
  return addDaysToDateStr(newStartStr, diffDays)
}

const RenovarContraCliDF = () => {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { state } = useLocation()
  const { selectedMenuInfo, infoHome } = useContext(GlobalContext)
  const concodorigen = state?.concodcontrato ?? ""

  const actionGrabar = selectedMenuInfo?.data?.barraAcciones?.find(
    (a) => a?.acccaption?.trim().toUpperCase() === "GRABAR",
  )

  const [formData, setFormData] = useState({
    concodcontrato: "AUTOGENERADO",
    concodorigen: "",
    clicodigo: "",
    clinombre: "",
    clicodigoFac: "",
    concodigo: "",
    tipcondescri: "",
    condescri: "",
    confecinicio: "",
    confecfin: "",
    confecfirma: getTodayDate(),
    confecinifac: "",
    confrecuencia: "MENSUAL",
    convalor: "0.00",
    constatus: "P",
  })

  const [servicios, setServicios] = useState([])
  const [periodos, setPeriodos] = useState([])

  const { data: fetchedData, isLoading: isFetching } = useQuery({
    queryKey: ["getContraCliRenovar", concodorigen],
    queryFn: async () => {
      const response = await api.post("/ContraCliDF/getByIdContraCliDF", { concodcontrato: concodorigen })
      let extracted = response?.data
      if (extracted?.data?.concodcontrato) extracted = extracted.data
      else if (extracted?.data?.data?.concodcontrato) extracted = extracted.data.data
      return extracted || {}
    },
    enabled: !!concodorigen,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    if (fetchedData && fetchedData.concodcontrato) {
      const nuevaFechaInicio = addDaysToDateStr(fetchedData.confecfin, 1)
      const nuevaFechaFin = calcSuggestedEndDate(fetchedData.confecinicio, fetchedData.confecfin, nuevaFechaInicio)

      setFormData({
        concodcontrato: "AUTOGENERADO",
        concodorigen: fetchedData.concodcontrato,
        clicodigo: fetchedData.clicodigo || "",
        clinombre: fetchedData.clinombre || "",
        clicodigoFac: fetchedData.clicodigoFac || "",
        concodigo: fetchedData.concodigo || "",
        tipcondescri: fetchedData.tipcondescri || "",
        condescri: fetchedData.condescri || "",
        confecinicio: nuevaFechaInicio,
        confecfin: nuevaFechaFin,
        confecfirma: getTodayDate(),
        confecinifac: nuevaFechaInicio,
        confrecuencia: fetchedData.confrecuencia || "MENSUAL",
        convalor: "0.00",
        constatus: "P",
      })

      setServicios(
        (fetchedData.servicios || []).map((s) => ({
          invcodigo: s.invcodigo,
          artcodigo: s.artcodigo,
          artdescri: s.artdescri,
          concantidad: s.concantidad,
          convalor: Number(s.convalor || 0).toFixed(2),
          contotal: Number(s.contotal || 0).toFixed(2),
        })),
      )
      setPeriodos([])
    }
  }, [fetchedData])

  useEffect(() => {
    const subtotal = servicios.reduce((acc, curr) => acc + (parseFloat(curr.contotal) || 0), 0)
    setFormData((prev) => ({ ...prev, convalor: (subtotal * (periodos.length || 1)).toFixed(2) }))
  }, [servicios, periodos])

  const { mutateAsync: SaveRenovacion, isPending: isSaving } = useMutation({
    queryKey: ["isRenewingContraCliDF"],
    fn: async (payload) => (await api.post("/AprobacionContraCliDF/renovarContraCliDF", payload)).data,
    showError: "modal",
    showSuccess: "toast",
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["AprobacionContraCliDF"] })
      await qc.invalidateQueries({ queryKey: ["ContraCliDF"] })

      const mensajeStr =
        typeof res?.data === "string"
          ? res.data
          : typeof res?.message === "string"
            ? res.message
            : "Renovación generada exitosamente"

      const confirmacion = window.confirm(`${mensajeStr}\n\n¿Desea imprimir el nuevo contrato en PDF ahora?`)
      if (confirmacion) {
        let codigoGenerado = res?.concodcontrato || res?.data?.concodcontrato
        if (!codigoGenerado && typeof mensajeStr === "string") {
          const partes = mensajeStr.split(" ")
          codigoGenerado = partes.length > 1 ? partes[1] : "AUTOGENERADO"
        }
        handlePrintContraCliPDF({ ...formData, concodcontrato: codigoGenerado }, servicios, periodos, infoHome)
      }

      navigate(-1)
    },
  })

  const handleInputChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: typeof value === "string" ? value.toUpperCase() : value }))
  }

  const handlePrecioChange = (idx, value) => {
    const n = [...servicios]
    n[idx].convalor = value
    const cant = parseFloat(n[idx].concantidad) || 0
    const val = parseFloat(value) || 0
    n[idx].contotal = (cant * val).toFixed(2)
    setServicios(n)
  }

  const generarPeriodos = () => {
    if (!formData.confecinifac || !formData.confecfin) return showWarning("Complete las fechas.")
    const start = parseLocalDate(formData.confecinifac)
    const end = parseLocalDate(formData.confecfin)
    if (start > end) return showWarning("La fecha de inicio de facturación no puede ser mayor a la fecha fin.")
    const current = new Date(start)
    const newPeriodos = []
    while (current <= end) {
      newPeriodos.push({ conmes: current.getMonth() + 1, conanio: current.getFullYear(), constatus: "P" })
      if (formData.confrecuencia === "MENSUAL") current.setMonth(current.getMonth() + 1)
      else current.setFullYear(current.getFullYear() + 1)
    }
    setPeriodos(newPeriodos)
  }

  const handleRemovePeriodo = (idx) => {
    const newPer = [...periodos]
    newPer.splice(idx, 1)
    setPeriodos(newPer)
  }

  const handleSubmit = async (e) => {
    if (e) e.preventDefault()
    if (!actionGrabar) return
    if (!formData.confecfin || formData.confecfin < formData.confecinicio) {
      return showWarning("La Fecha de Fin no puede ser menor a la Fecha de Inicio.")
    }
    if (periodos.length === 0) {
      return showWarning("Debe generar la proyección de períodos antes de guardar la renovación.")
    }
    await SaveRenovacion({
      concodorigen: formData.concodorigen,
      condescri: formData.condescri,
      confecinicio: formData.confecinicio,
      confecfin: formData.confecfin,
      confecfirma: formData.confecfirma,
      confecinifac: formData.confecinifac,
      servicios,
      periodos,
    })
  }

  return (
    <ThemeProvider theme={theme}>
      <Header />
      <div className="main main-app p-3 p-lg-4">
        <BackIcon />
        <Box sx={{ mb: 2 }}>
          {actionGrabar && (
            <Tooltip title={actionGrabar.acccaption || "Grabar Renovación"}>
              <IconButton
                onClick={handleSubmit}
                disabled={isSaving || isFetching}
                sx={{ border: "1px solid #ddd", bgcolor: "white" }}
              >
                {getIconComponent(actionGrabar.accnameicono, actionGrabar.acctipoico)}
              </IconButton>
            </Tooltip>
          )}
        </Box>

        <div style={{ display: "flex", justifyContent: "center", marginBottom: "25px", fontSize: "25px" }}>
          <b>Renovación de Contrato de Cliente</b>
        </div>

        <CustomBackdrop isLoading={isSaving || isFetching} />

        <Box sx={StyledRoot} component="form" onSubmit={handleSubmit}>
          <Alert severity="info" sx={{ mb: 3 }}>
            <b>Reglas de Renovación:</b> La fecha de inicio se fija automáticamente al día siguiente del vencimiento del
            contrato origen (<b>{formData.concodorigen}</b>). Solo puede ajustar <b>precios unitarios</b>, fechas de
            vigencia/facturación y generar los nuevos períodos. El contrato renovado nacerá en estado <b>PENDIENTE</b>.
          </Alert>

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <AssignmentIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  DATOS GENERALES DE LA RENOVACIÓN
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Grid container spacing={3}>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Nuevo Nº Contrato"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.concodcontrato}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Contrato Origen"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.concodorigen}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Cliente"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.clicodigo ? `${formData.clicodigo} - ${formData.clinombre}` : ""}
                    sx={{ bgcolor: "#f9f9f9" }}
                  />
                </Grid>

                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    label="Cliente a Facturar (Asociado)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.clicodigoFac || "-"}
                    sx={{ bgcolor: "#f9f9f9" }}
                  />
                </Grid>
                <Grid item xs={12} sm={5}>
                  <TextField
                    fullWidth
                    label="Tipo Contrato"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.concodigo ? `${formData.concodigo} - ${formData.tipcondescri}` : ""}
                    sx={{ bgcolor: "#f9f9f9" }}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Estado Inicial"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value="PENDIENTE"
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>

                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    label="Descripción"
                    InputLabelProps={{ shrink: true }}
                    value={formData.condescri}
                    onChange={(e) => handleInputChange("condescri", e.target.value)}
                  />
                </Grid>

                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Inicio (F. Fin Origen + 1)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.confecinicio}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Fin *"
                    InputLabelProps={{ shrink: true }}
                    value={formData.confecfin}
                    onChange={(e) => handleInputChange("confecfin", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Firma *"
                    InputLabelProps={{ shrink: true }}
                    value={formData.confecfirma}
                    onChange={(e) => handleInputChange("confecfirma", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="Inicio Facturación *"
                    InputLabelProps={{ shrink: true }}
                    value={formData.confecinifac}
                    onChange={(e) => handleInputChange("confecinifac", e.target.value)}
                  />
                </Grid>

                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Frecuencia"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.confrecuencia}
                    sx={{ bgcolor: "#f9f9f9" }}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Total Renovación ($)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.convalor}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
              </Grid>
            </AccordionDetails>
          </Accordion>

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <ListAltIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  DETALLE DE SERVICIOS (Solo Precio Unitario Editable)
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead sx={{ bgcolor: "#f5f5f5" }}>
                    <TableRow>
                      <TableCell sx={{ width: "60px" }}>
                        <b>Inv</b>
                      </TableCell>
                      <TableCell sx={{ width: "160px" }}>
                        <b>Cód. Art</b>
                      </TableCell>
                      <TableCell>
                        <b>Descripción</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "90px" }}>
                        <b>Cant.</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "130px" }}>
                        <b>Valor Uni. (*)</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "110px" }}>
                        <b>Subtotal</b>
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {servicios.map((row, idx) => (
                      <TableRow key={idx}>
                        <TableCell>{row.invcodigo}</TableCell>
                        <TableCell>{row.artcodigo}</TableCell>
                        <TableCell>{row.artdescri}</TableCell>
                        <TableCell align="right">{row.concantidad}</TableCell>
                        <TableCell align="right">
                          <TextField
                            type="number"
                            variant="standard"
                            inputProps={{ style: { textAlign: "right" }, step: "0.01", min: "0" }}
                            value={row.convalor}
                            onChange={(e) => handlePrecioChange(idx, e.target.value)}
                          />
                        </TableCell>
                        <TableCell align="right">${row.contotal}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </AccordionDetails>
          </Accordion>

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <DateRangeIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  PROYECCIÓN DE FACTURACIÓN
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Box sx={{ mb: 2, display: "flex", justifyContent: "flex-end" }}>
                <Button variant="contained" color="secondary" startIcon={<AutorenewIcon />} onClick={generarPeriodos}>
                  Generar Períodos
                </Button>
              </Box>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead sx={{ bgcolor: "#f5f5f5" }}>
                    <TableRow>
                      <TableCell align="center">
                        <b>#</b>
                      </TableCell>
                      <TableCell align="center">
                        <b>Mes</b>
                      </TableCell>
                      <TableCell align="center">
                        <b>Año</b>
                      </TableCell>
                      <TableCell align="center">
                        <b>Estado</b>
                      </TableCell>
                      <TableCell align="center">
                        <b>X</b>
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {periodos.map((per, idx) => (
                      <TableRow key={idx}>
                        <TableCell align="center">{idx + 1}</TableCell>
                        <TableCell align="center">{per.conmes}</TableCell>
                        <TableCell align="center">{per.conanio}</TableCell>
                        <TableCell align="center">PENDIENTE</TableCell>
                        <TableCell align="center">
                          <IconButton size="small" color="error" onClick={() => handleRemovePeriodo(idx)}>
                            <DeleteIcon />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </AccordionDetails>
          </Accordion>
        </Box>
      </div>
    </ThemeProvider>
  )
}

export default RenovarContraCliDF
