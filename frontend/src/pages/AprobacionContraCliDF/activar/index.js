import { useContext } from "react"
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
import Swal from "sweetalert2"
import CustomBackdrop from "../../../components/CustomBackdrop"
import { useMutation, useQuery, api } from "../../../api"
import { GlobalContext } from "../../../contexts/GlobalContext"
import getIconComponent from "../../utils/getIconComponent"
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

const getStatusLabel = (status) => {
  if (status === "P") return "PENDIENTE"
  if (status === "A") return "ACTIVO"
  if (status === "I") return "INACTIVO"
  if (status === "N") return "ANULADO"
  return status || ""
}

const ActivarContraCliDF = () => {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { state } = useLocation()
  const { selectedMenuInfo, infoHome } = useContext(GlobalContext)
  const concodcontrato = state?.concodcontrato ?? ""

  const barraAcciones = selectedMenuInfo?.data?.barraAcciones || []
  const actionGrabar = barraAcciones.find((a) => a?.acccaption?.trim().toUpperCase() === "GRABAR")
  const actionImprimir = barraAcciones.find((a) => a?.acccaption?.trim().toUpperCase() === "IMPRIMIR")

  const { data: contrato, isLoading: isFetching } = useQuery({
    queryKey: ["getContraCliActivar", concodcontrato],
    queryFn: async () => {
      const response = await api.post("/ContraCliDF/getByIdContraCliDF", { concodcontrato })
      let extracted = response?.data
      if (extracted?.data?.concodcontrato) extracted = extracted.data
      else if (extracted?.data?.data?.concodcontrato) extracted = extracted.data.data
      return extracted || {}
    },
    enabled: !!concodcontrato,
    refetchOnWindowFocus: false,
  })

  const { mutateAsync: ejecutarActivacion, isPending: isActivating } = useMutation({
    queryKey: ["isActivatingContraCliDF"],
    fn: async (payload) => (await api.post("/AprobacionContraCliDF/activarContraCliDF", payload)).data,
    showError: "modal",
    showSuccess: "toast",
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["AprobacionContraCliDF"] })
      await qc.invalidateQueries({ queryKey: ["ContraCliDF"] })
      navigate(-1)
    },
  })

  const handleConfirmarActivacion = async () => {
    if (!actionGrabar || contrato?.constatus !== "P") return

    const result = await Swal.fire({
      title: "¿Activar Contrato?",
      text: `El contrato ${contrato.concodcontrato} pasará a estado ACTIVO y ya no podrá ser modificado.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonColor: "#2E7D32",
      cancelButtonColor: "#d33",
      confirmButtonText: "Sí, Activar",
      cancelButtonText: "Cancelar",
    })

    if (result.isConfirmed) {
      await ejecutarActivacion({
        concodcontrato: contrato.concodcontrato,
        confecmsys: contrato.confecmsys,
        conhormsys: contrato.conhormsys,
      })
    }
  }

  const esPendiente = contrato?.constatus === "P"
  const servicios = contrato?.servicios || []
  const periodos = contrato?.periodos || []

  return (
    <ThemeProvider theme={theme}>
      <Header />
      <div className="main main-app p-3 p-lg-4">
        <BackIcon />
        <Box sx={{ mb: 2, display: "flex", gap: 1 }}>
          {actionGrabar && esPendiente && (
            <Tooltip title={actionGrabar.acccaption || "Grabar (Activar Contrato)"}>
              <IconButton
                onClick={handleConfirmarActivacion}
                disabled={isActivating || isFetching}
                sx={{ border: "1px solid #ddd", bgcolor: "white" }}
              >
                {getIconComponent(actionGrabar.accnameicono, actionGrabar.acctipoico)}
              </IconButton>
            </Tooltip>
          )}

          {actionImprimir && (
            <Tooltip title={actionImprimir.acccaption || "Imprimir Contrato"}>
              <IconButton
                onClick={() => handlePrintContraCliPDF(contrato, servicios, periodos, infoHome)}
                disabled={isFetching || !contrato?.concodcontrato}
                sx={{ border: "1px solid #ddd", bgcolor: "white", color: "#196C87" }}
              >
                {getIconComponent(actionImprimir.accnameicono, actionImprimir.acctipoico)}
              </IconButton>
            </Tooltip>
          )}
        </Box>

        <div style={{ display: "flex", justifyContent: "center", marginBottom: "25px", fontSize: "25px" }}>
          <b>{esPendiente ? "Aprobación y Activación de Contrato" : "Consulta de Contrato"}</b>
        </div>

        <CustomBackdrop isLoading={isFetching || isActivating} />

        <Box sx={StyledRoot}>
          {!isFetching && contrato?.concodcontrato && (
            <Alert severity={esPendiente ? "info" : "success"} sx={{ mb: 3 }}>
              {esPendiente
                ? "Verifique los datos, servicios y períodos. Al grabar, el contrato pasará a estado ACTIVO tal cual fue registrado y quedará listo para facturación."
                : `Este contrato se encuentra en estado ${getStatusLabel(contrato.constatus)}.`}
            </Alert>
          )}

          <Accordion defaultExpanded sx={accordionStyles}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <AssignmentIcon color="primary" fontSize="small" />
                <Typography variant="subtitle2" fontWeight="bold" color="primary">
                  DATOS GENERALES (Solo Lectura)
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
                    value={contrato?.concodcontrato || ""}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                <Grid item xs={12} sm={5}>
                  <TextField
                    fullWidth
                    label="Cliente"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.clicodigo ? `${contrato.clicodigo} - ${contrato.clinombre || ""}` : ""}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    label="Cliente a Facturar (Asociado)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.clicodigoFac || "-"}
                  />
                </Grid>

                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Tipo Contrato"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.concodigo ? `${contrato.concodigo} - ${contrato.tipcondescri || ""}` : ""}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Descripción"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.condescri || ""}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Estado"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={getStatusLabel(contrato?.constatus)}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>

                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="F. Inicio"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.confecinicio || ""}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="F. Fin"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.confecfin || ""}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="F. Firma"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.confecfirma || ""}
                  />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField
                    fullWidth
                    label="Inicio Facturación"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.confecinifac || ""}
                  />
                </Grid>

                <Grid item xs={12} sm={contrato?.concodorigen ? 4 : 6}>
                  <TextField
                    fullWidth
                    label="Frecuencia"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={contrato?.confrecuencia || ""}
                  />
                </Grid>
                <Grid item xs={12} sm={contrato?.concodorigen ? 4 : 6}>
                  <TextField
                    fullWidth
                    label="Total ($)"
                    InputLabelProps={{ shrink: true }}
                    InputProps={{ readOnly: true }}
                    value={Number(contrato?.convalor || 0).toFixed(2)}
                    sx={{ bgcolor: "#f0f0f0" }}
                  />
                </Grid>
                {contrato?.concodorigen && (
                  <Grid item xs={12} sm={4}>
                    <TextField
                      fullWidth
                      label="Contrato Origen (Renovación)"
                      InputLabelProps={{ shrink: true }}
                      InputProps={{ readOnly: true }}
                      value={contrato.concodorigen}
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
                  DETALLE DE SERVICIOS (Solo Lectura)
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead sx={{ bgcolor: "#f5f5f5" }}>
                    <TableRow>
                      <TableCell>
                        <b>Inv</b>
                      </TableCell>
                      <TableCell>
                        <b>Cód. Art</b>
                      </TableCell>
                      <TableCell>
                        <b>Descripción</b>
                      </TableCell>
                      <TableCell align="right">
                        <b>Cant.</b>
                      </TableCell>
                      <TableCell align="right">
                        <b>Valor Uni.</b>
                      </TableCell>
                      <TableCell align="right">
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
                        <TableCell align="right">${Number(row.convalor || 0).toFixed(2)}</TableCell>
                        <TableCell align="right">${Number(row.contotal || 0).toFixed(2)}</TableCell>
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
                  PROYECCIÓN DE FACTURACIÓN (Solo Lectura)
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails>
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
                        <b>Factura Relacionada</b>
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {periodos.map((per, idx) => (
                      <TableRow key={idx}>
                        <TableCell align="center">{per.consecuen || idx + 1}</TableCell>
                        <TableCell align="center">{per.conmes}</TableCell>
                        <TableCell align="center">{per.conanio}</TableCell>
                        <TableCell align="center">{getStatusLabel(per.constatus)}</TableCell>
                        <TableCell align="center">{per.facnumfac || "-"}</TableCell>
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

export default ActivarContraCliDF
