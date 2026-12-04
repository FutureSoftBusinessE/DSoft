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
  Autocomplete,
} from "@mui/material"
import { createTheme, ThemeProvider } from "@mui/material/styles"
import CustomBackdrop from "../../../components/CustomBackdrop"
import { useMutation, useQuery, api, showWarning } from "../../../api"
import { GlobalContext } from "../../../contexts/GlobalContext"
import getIconComponent from "../../utils/getIconComponent"
import DeleteIcon from "@mui/icons-material/Delete"
import AddCircleIcon from "@mui/icons-material/AddCircle"
import AutorenewIcon from "@mui/icons-material/Autorenew"
import ExpandMoreIcon from "@mui/icons-material/ExpandMore"
import AssignmentIcon from "@mui/icons-material/Assignment"
import ListAltIcon from "@mui/icons-material/ListAlt"
import DateRangeIcon from "@mui/icons-material/DateRange"
import { handlePrintContraCliPDF } from "../utils/printContraCliHelper"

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

const getStatusLabel = (status) => {
  if (status === "P") return "PENDIENTE"
  if (status === "A") return "ACTIVO"
  if (status === "I") return "INACTIVO"
  if (status === "N") return "ANULADO"
  return status || ""
}

const EditarContraCliDF = () => {
  const navigate = useNavigate()
  const { state } = useLocation()
  const { selectedMenuInfo, infoHome } = useContext(GlobalContext)
  const concodcontratoViejo = state?.concodcontrato ?? ""

  const [isEditable, setIsEditable] = useState(false)
  const [lockReason, setLockReason] = useState("")

  const [formData, setFormData] = useState({
    concodcontrato: "",
    concodorigen: "",
    clicodigo: "",
    clinombre: "",
    clicodigoFac: "",
    concodigo: "",
    condescri: "",
    confecinicio: getTodayDate(),
    confecfin: getTodayDate(),
    confecfirma: getTodayDate(),
    confecinifac: getTodayDate(),
    confrecuencia: "MENSUAL",
    convalor: 0.0,
    constatus: "P",
    confecmsys: "",
    conhormsys: "",
  })

  const [servicios, setServicios] = useState([])
  const [periodos, setPeriodos] = useState([])

  // 1. CARGA DE COMBOS
  const { data: rawInitialData, isLoading: isLoadingCombos } = useQuery({
    queryKey: ["getInitialDataContraCli"],
    queryFn: async () => {
      try {
        const response = await api.post("/ContraCliDF/getInitialDataDF")
        return response?.data?.data?.data || response?.data?.data || {}
      } catch (error) {
        return { clientes: [], clientesAso: [], tiposContrato: [], articulos: [] }
      }
    },
    refetchOnWindowFocus: false,
  })

  const listaClientes = (Array.isArray(rawInitialData?.clientes) ? rawInitialData.clientes : []).map((i) => ({
    id: i.clicodigo,
    label: `${i.clicodigo} - ${i.clinombre || ""}`,
    nombre: i.clinombre,
  }))

  const listaClientesAso = (Array.isArray(rawInitialData?.clientesAso) ? rawInitialData.clientesAso : []).map((i) => ({
    id: i.clicodigo,
    label: `${i.clicodigo} - ${i.clinombre || ""}`,
    nombre: i.clinombre,
  }))

  const listaTipos = (Array.isArray(rawInitialData?.tiposContrato) ? rawInitialData.tiposContrato : []).map((i) => ({
    id: i.concodigo,
    label: `${i.concodigo} - ${i.condescri || ""}`,
    frecuencia: i.confrecuencia,
  }))

  const listaArticulos = (Array.isArray(rawInitialData?.articulos) ? rawInitialData.articulos : []).map((i) => ({
    id: i.artcodigo,
    label: `${i.artcodigo} - ${i.artdescri || ""}`,
    invcodigo: i.invcodigo,
    artdescri: i.artdescri,
    precio1: i.precio1,
  }))

  // 2. CARGA DEL CONTRATO
  const { data: fetchedData, isLoading: isFetching } = useQuery({
    queryKey: ["getContraCliById", concodcontratoViejo],
    queryFn: async () => {
      const response = await api.post("/ContraCliDF/getByIdContraCliDF", { concodcontrato: concodcontratoViejo })
      let dataExtracted = response?.data
      if (dataExtracted?.data?.concodcontrato) dataExtracted = dataExtracted.data
      else if (dataExtracted?.data?.data?.concodcontrato) dataExtracted = dataExtracted.data.data
      return dataExtracted || {}
    },
    enabled: !!concodcontratoViejo,
    refetchOnWindowFocus: false,
  })

  // 3. POBLAR FORMULARIO Y EVALUAR REGLA DE ESTADO PENDIENTE
  useEffect(() => {
    if (fetchedData && fetchedData.concodcontrato) {
      setFormData({
        concodcontrato: fetchedData.concodcontrato || "",
        concodorigen: fetchedData.concodorigen || "",
        clicodigo: fetchedData.clicodigo || "",
        clinombre: fetchedData.clinombre || "",
        clicodigoFac: fetchedData.clicodigoFac || "",
        concodigo: fetchedData.concodigo || "",
        condescri: fetchedData.condescri || "",
        confecinicio: fetchedData.confecinicio || "",
        confecfin: fetchedData.confecfin || "",
        confecfirma: fetchedData.confecfirma || "",
        confecinifac: fetchedData.confecinifac || "",
        confrecuencia: fetchedData.confrecuencia || "MENSUAL",
        convalor: Number(fetchedData.convalor || 0).toFixed(2),
        constatus: fetchedData.constatus || "P",
        confecmsys: fetchedData.confecmsys || "",
        conhormsys: fetchedData.conhormsys || "",
      })
      setServicios(
        (fetchedData.servicios || []).map((s) => ({
          ...s,
          convalor: Number(s.convalor || 0).toFixed(2),
          contotal: Number(s.contotal || 0).toFixed(2),
        })),
      )
      setPeriodos(fetchedData.periodos || [])

      const hasFacturas = (fetchedData.periodos || []).some((p) => p.facnumfac && p.facnumfac.trim() !== "")
      if (fetchedData.constatus !== "P") {
        setIsEditable(false)
        setLockReason(
          `El contrato se encuentra en estado ${getStatusLabel(fetchedData.constatus)}. Solo se pueden editar contratos en estado PENDIENTE.`,
        )
      } else if (hasFacturas) {
        setIsEditable(false)
        setLockReason("El contrato tiene FACTURAS emitidas. Edición bloqueada.")
      } else {
        setIsEditable(true)
        setLockReason("")
      }
    }
  }, [fetchedData])

  // Recálculo automático del total solo cuando el contrato es editable
  useEffect(() => {
    if (!isEditable || !formData.concodcontrato) return
    const subtotal = servicios?.reduce((acc, curr) => acc + (parseFloat(curr.contotal) || 0), 0)
    setFormData((prev) => ({ ...prev, convalor: (subtotal * (periodos.length || 1)).toFixed(2) }))
  }, [servicios, periodos, isEditable, formData.concodcontrato])

  const { mutateAsync: SaveEdicion, isPending: isSaving } = useMutation({
    queryKey: ["isEditingContraCliDF"],
    fn: async (d) => (await api.post("/ContraCliDF/updateContraCliDF", d)).data,
    showError: "modal",
    showSuccess: "toast",
    onSuccess: () => navigate(-1),
  })

  const handleInputChange = (field, value) => {
    if (!isEditable) return
    setFormData((prev) => ({ ...prev, [field]: typeof value === "string" ? value.toUpperCase() : value }))
  }

  const handleTipoContratoChange = (newValue) => {
    if (!isEditable) return
    const codigo = newValue ? newValue.id : ""
    const frecuencia = newValue ? newValue.frecuencia : "MENSUAL"
    setFormData((prev) => ({ ...prev, concodigo: codigo, confrecuencia: frecuencia }))
  }

  const generarPeriodos = () => {
    if (!isEditable) return
    if (!formData.confecinifac || !formData.confecfin) return showWarning("Complete las fechas.")
    const start = new Date(formData.confecinifac + "T00:00:00")
    const end = new Date(formData.confecfin + "T00:00:00")
    if (start > end) return showWarning("Fecha de inicio no puede ser mayor a la final.")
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
    if (!isEditable) return
    const newPer = [...periodos]
    newPer.splice(idx, 1)
    setPeriodos(newPer)
  }

  const handleServicioChangeAuto = (idx, newValue) => {
    if (!isEditable) return
    const n = [...servicios]
    if (newValue) {
      n[idx].invcodigo = newValue.invcodigo
      n[idx].artcodigo = newValue.id
      n[idx].artdescri = newValue.artdescri
      n[idx].convalor = parseFloat(newValue.precio1 || 0).toFixed(2)
      n[idx].contotal = (parseFloat(n[idx].concantidad || 1) * parseFloat(newValue.precio1 || 0)).toFixed(2)
    } else {
      n[idx].invcodigo = "01"
      n[idx].artcodigo = ""
      n[idx].artdescri = ""
      n[idx].convalor = "0.00"
      n[idx].contotal = "0.00"
    }
    setServicios(n)
  }

  const handleServicioGridChange = (idx, field, value) => {
    if (!isEditable) return
    const n = [...servicios]
    n[idx][field] = typeof value === "string" ? value.toUpperCase() : value
    if (field === "concantidad" || field === "convalor") {
      const cant = parseFloat(n[idx].concantidad) || 0
      const val = parseFloat(n[idx].convalor) || 0
      n[idx].contotal = (cant * val).toFixed(2)
    }
    setServicios(n)
  }

  const handleSubmit = async (e) => {
    if (e) e.preventDefault()
    if (!isEditable) return
    if (!formData.clicodigo || !formData.concodigo) return showWarning("Seleccione Cliente y Tipo de Contrato.")
    if (servicios.length === 0) return showWarning("Debe añadir al menos un servicio.")
    if (periodos.length === 0) return showWarning("Debe generar la proyección de períodos.")
    await SaveEdicion({ ...formData, servicios, periodos })
  }

  const actionGrabar = selectedMenuInfo?.data?.barraAcciones?.find((a) => a.acccaption === "GRABAR")
  const actionImprimir = selectedMenuInfo?.data?.barraAcciones?.find((a) => a.acccaption === "IMPRIMIR")

  return (
    <ThemeProvider theme={theme}>
      <Header />
      <div className="main main-app p-3 p-lg-4">
        <BackIcon />
        <Box sx={{ mb: 2, display: "flex", gap: 1 }}>
          {actionGrabar && isEditable && (
            <Tooltip title="Grabar Cambios">
              <IconButton
                onClick={handleSubmit}
                disabled={isSaving || isFetching || isLoadingCombos}
                sx={{ border: "1px solid #ddd", bgcolor: "white" }}
              >
                {getIconComponent(actionGrabar.accnameicono, actionGrabar.acctipoico)}
              </IconButton>
            </Tooltip>
          )}

          {actionImprimir && (
            <Tooltip title="Imprimir Contrato">
              <IconButton
                onClick={() => handlePrintContraCliPDF(formData, servicios, periodos, infoHome)}
                disabled={isFetching || !formData.concodcontrato}
                sx={{ border: "1px solid #ddd", bgcolor: "white", color: "#196C87" }}
              >
                {getIconComponent(actionImprimir.accnameicono, actionImprimir.acctipoico)}
              </IconButton>
            </Tooltip>
          )}
        </Box>

        <div style={{ display: "flex", justifyContent: "center", marginBottom: "30px", fontSize: "25px" }}>
          <b>{isEditable ? "Edición de Contrato (Pendiente)" : "Visualización de Contrato"}</b>
        </div>

        <CustomBackdrop isLoading={isSaving || isFetching || isLoadingCombos} />

        <Box sx={StyledRoot} component="form" onSubmit={handleSubmit}>
          {!isEditable && !isFetching && lockReason !== "" && (
            <Alert severity="warning" sx={{ mb: 3 }}>
              <b>Aviso:</b> {lockReason} Solo puede visualizar o imprimir.
            </Alert>
          )}

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <AssignmentIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  {isEditable ? "DATOS GENERALES" : "DATOS GENERALES (Solo Lectura)"}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <Grid container spacing={3}>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Nº Contrato"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.concodcontrato}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                <Grid item xs={12} sm={5}>
                  <Autocomplete
                    readOnly={!isEditable}
                    options={listaClientes}
                    getOptionLabel={(o) => o.label || ""}
                    value={
                      listaClientes.find((c) => c.id === formData.clicodigo) ||
                      (formData.clicodigo
                        ? {
                            id: formData.clicodigo,
                            label: `${formData.clicodigo}${formData.clinombre ? ` - ${formData.clinombre}` : ""}`,
                          }
                        : null)
                    }
                    onChange={(e, v) => {
                      if (!isEditable) return
                      setFormData((prev) => ({
                        ...prev,
                        clicodigo: v ? v.id : "",
                        clinombre: v ? v.nombre : "",
                      }))
                    }}
                    renderInput={(p) => <TextField {...p} label="Cliente *" InputLabelProps={{ shrink: true }} />}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Autocomplete
                    readOnly={!isEditable}
                    options={listaClientesAso}
                    getOptionLabel={(o) => o.label || ""}
                    value={
                      listaClientesAso.find((c) => c.id === formData.clicodigoFac) ||
                      (formData.clicodigoFac ? { id: formData.clicodigoFac, label: formData.clicodigoFac } : null)
                    }
                    onChange={(e, v) => handleInputChange("clicodigoFac", v ? v.id : "")}
                    renderInput={(p) => (
                      <TextField {...p} label="Cliente a Facturar (Asociado)" InputLabelProps={{ shrink: true }} />
                    )}
                  />
                </Grid>

                <Grid item xs={12} sm={3}>
                  <Autocomplete
                    readOnly={!isEditable}
                    options={listaTipos}
                    getOptionLabel={(o) => o.label || ""}
                    value={
                      listaTipos.find((t) => t.id === formData.concodigo) ||
                      (formData.concodigo ? { id: formData.concodigo, label: formData.concodigo } : null)
                    }
                    onChange={(e, v) => handleTipoContratoChange(v)}
                    renderInput={(p) => <TextField {...p} label="Tipo Contrato *" InputLabelProps={{ shrink: true }} />}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Descripción"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: !isEditable }}
                    value={formData.condescri}
                    onChange={(e) => handleInputChange("condescri", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Estado"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={getStatusLabel(formData.constatus)}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>

                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Inicio"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: !isEditable }}
                    value={formData.confecinicio}
                    onChange={(e) => handleInputChange("confecinicio", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Fin"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: !isEditable }}
                    value={formData.confecfin}
                    onChange={(e) => handleInputChange("confecfin", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="F. Firma"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: !isEditable }}
                    value={formData.confecfirma}
                    onChange={(e) => handleInputChange("confecfirma", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    type="date"
                    label="Inicio Facturación"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: !isEditable }}
                    value={formData.confecinifac}
                    onChange={(e) => handleInputChange("confecinifac", e.target.value)}
                  />
                </Grid>
                <Grid item xs={12} sm={formData.concodorigen ? 4 : 6}>
                  <TextField
                    fullWidth
                    label="Frecuencia"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.confrecuencia}
                    sx={{ bgcolor: "#f9f9f9" }}
                  />
                </Grid>
                <Grid item xs={12} sm={formData.concodorigen ? 4 : 6}>
                  <TextField
                    fullWidth
                    label="Total ($)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={formData.convalor}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                {formData.concodorigen && (
                  <Grid item xs={12} sm={4}>
                    <TextField
                      fullWidth
                      label="Contrato Origen (Renovación)"
                      InputLabelProps={{ shrink: true }}
                      InputProps={{ readOnly: true }}
                      value={formData.concodorigen}
                      sx={{ bgcolor: "#f0f0f0" }}
                    />
                  </Grid>
                )}
              </Grid>
            </AccordionDetails>
          </Accordion>

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <ListAltIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  {isEditable ? "DETALLE DE SERVICIOS" : "DETALLE DE SERVICIOS (Solo Lectura)"}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              {isEditable && (
                <Box sx={{ mb: 2, display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    variant="outlined"
                    startIcon={<AddCircleIcon />}
                    onClick={() =>
                      setServicios([
                        ...servicios,
                        {
                          invcodigo: "01",
                          artcodigo: "",
                          artdescri: "",
                          concantidad: 1,
                          convalor: "0.00",
                          contotal: "0.00",
                        },
                      ])
                    }
                  >
                    Añadir Línea
                  </Button>
                </Box>
              )}
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead sx={{ bgcolor: "#f5f5f5" }}>
                    <TableRow>
                      <TableCell sx={{ width: "50px" }}>
                        <b>Inv</b>
                      </TableCell>
                      <TableCell sx={{ minWidth: "230px" }}>
                        <b>Servicio (Cód - Desc)</b>
                      </TableCell>
                      <TableCell sx={{ minWidth: "200px" }}>
                        <b>Descripción</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "80px" }}>
                        <b>Cant.</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "100px" }}>
                        <b>Valor Uni.</b>
                      </TableCell>
                      <TableCell align="right" sx={{ width: "100px" }}>
                        <b>Subtotal</b>
                      </TableCell>
                      {isEditable && (
                        <TableCell align="center" sx={{ width: "50px" }}>
                          <b>X</b>
                        </TableCell>
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {servicios?.map((row, idx) => (
                      <TableRow key={idx}>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <TextField
                            InputProps={{ readOnly: true }}
                            variant="standard"
                            fullWidth
                            value={row.invcodigo}
                          />
                        </TableCell>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <Autocomplete
                            readOnly={!isEditable}
                            options={listaArticulos}
                            getOptionLabel={(o) => o.label || ""}
                            value={
                              listaArticulos.find((a) => a.id === row.artcodigo) ||
                              (row.artcodigo ? { id: row.artcodigo, label: row.artcodigo } : null)
                            }
                            onChange={(e, v) => handleServicioChangeAuto(idx, v)}
                            renderInput={(p) => (
                              <TextField {...p} variant="standard" placeholder="Escriba para buscar..." />
                            )}
                          />
                        </TableCell>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <TextField
                            variant="standard"
                            fullWidth
                            InputProps={{ readOnly: !isEditable }}
                            value={row.artdescri}
                            onChange={(e) => handleServicioGridChange(idx, "artdescri", e.target.value)}
                          />
                        </TableCell>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <TextField
                            type="number"
                            variant="standard"
                            InputProps={{ readOnly: !isEditable }}
                            inputProps={{ style: { textAlign: "right" } }}
                            value={row.concantidad}
                            onChange={(e) => handleServicioGridChange(idx, "concantidad", e.target.value)}
                          />
                        </TableCell>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <TextField
                            type="number"
                            variant="standard"
                            InputProps={{ readOnly: !isEditable }}
                            inputProps={{ style: { textAlign: "right" }, step: "0.01" }}
                            value={row.convalor}
                            onChange={(e) => handleServicioGridChange(idx, "convalor", e.target.value)}
                          />
                        </TableCell>
                        <TableCell padding="none" sx={{ px: 1 }}>
                          <Typography align="right" variant="body2">
                            ${row.contotal}
                          </Typography>
                        </TableCell>
                        {isEditable && (
                          <TableCell align="center" padding="none">
                            <IconButton
                              color="error"
                              size="small"
                              onClick={() => {
                                const n = [...servicios]
                                n.splice(idx, 1)
                                setServicios(n)
                              }}
                            >
                              <DeleteIcon />
                            </IconButton>
                          </TableCell>
                        )}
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
                  {isEditable ? "PROYECCIÓN DE FACTURACIÓN" : "PROYECCIÓN DE FACTURACIÓN (Solo Lectura)"}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              {isEditable && (
                <Box sx={{ mb: 2, display: "flex", justifyContent: "flex-end" }}>
                  <Button variant="contained" color="secondary" startIcon={<AutorenewIcon />} onClick={generarPeriodos}>
                    Generar Períodos
                  </Button>
                </Box>
              )}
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
                      {!isEditable && (
                        <TableCell align="center">
                          <b>Factura Relacionada</b>
                        </TableCell>
                      )}
                      {isEditable && (
                        <TableCell align="center">
                          <b>X</b>
                        </TableCell>
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {periodos?.map((per, idx) => (
                      <TableRow key={idx}>
                        <TableCell align="center">{per.consecuen || idx + 1}</TableCell>
                        <TableCell align="center">{per.conmes}</TableCell>
                        <TableCell align="center">{per.conanio}</TableCell>
                        <TableCell align="center">{getStatusLabel(per.constatus)}</TableCell>
                        {!isEditable && (
                          <TableCell align="center">
                            {per.facnumfac ? (
                              <Typography variant="body2" color="error" fontWeight="bold">
                                {per.facnumfac}
                              </Typography>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                        )}
                        {isEditable && (
                          <TableCell align="center">
                            <IconButton size="small" color="error" onClick={() => handleRemovePeriodo(idx)}>
                              <DeleteIcon />
                            </IconButton>
                          </TableCell>
                        )}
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

export default EditarContraCliDF
