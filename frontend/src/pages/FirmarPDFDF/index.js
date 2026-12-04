/* eslint-disable camelcase */
import React, { useState, useEffect, useRef, useCallback } from "react"
import * as pdfjsLib from "pdfjs-dist"
import Header from "../../layouts/Header"
import { createTheme, ThemeProvider } from "@mui/material/styles"
import {
  Box,
  Grid,
  TextField,
  Button,
  Typography,
  Stack,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Paper as MuiPaper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  IconButton,
  RadioGroup,
  Radio,
  FormControlLabel,
  FormControl,
  FormLabel,
  Chip,
  CircularProgress,
  Tooltip,
} from "@mui/material"
import ExpandMoreIcon from "@mui/icons-material/ExpandMore"
import BackIcon from "../../components/BackIcon"
import { api, showWarning } from "../../api"
import CustomBackdrop from "../../components/CustomBackdrop"
import { useQuery } from "@tanstack/react-query"

import CloudUploadIcon from "@mui/icons-material/CloudUpload"
import VerifiedUserIcon from "@mui/icons-material/VerifiedUser"
import FilePresentIcon from "@mui/icons-material/FilePresent"
import CheckIcon from "@mui/icons-material/Check"
import HighlightOffIcon from "@mui/icons-material/HighlightOff"
import ArrowBackIosIcon from "@mui/icons-material/ArrowBackIos"
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos"
import QrCode2Icon from "@mui/icons-material/QrCode2"
import LayersIcon from "@mui/icons-material/Layers"
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline"
import ZoomInIcon from "@mui/icons-material/ZoomIn"
import ZoomOutIcon from "@mui/icons-material/ZoomOut"
import FitScreenIcon from "@mui/icons-material/FitScreen"
import fetchwrapper from "../../services/interceptors/fetchwrapper"

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.js", import.meta.url).toString()

const theme = createTheme({
  palette: { primary: { main: "#196C87" }, secondary: { main: "#2e7d32" }, info: { main: "#0288d1" } },
})

const StyledRootStyles = { width: "100%", maxWidth: "1200px", margin: "64px auto 0 auto", padding: "20px" }

// Dimensiones base de la firma en Puntos PDF (200x48 pt)
const SIGNATURE_WIDTH = 200
const SIGNATURE_HEIGHT = 48

// Calcula el tamaño efectivo del sello en puntos PDF (escala proporcionalmente en hojas muy pequeñas)
const getEffectiveStampPt = (pageWidthPt, pageHeightPt) => {
  let w = SIGNATURE_WIDTH
  let h = SIGNATURE_HEIGHT
  if (pageWidthPt > 0 && w > pageWidthPt) {
    const ratio = pageWidthPt / w
    w = pageWidthPt
    h = h * ratio
  }
  if (pageHeightPt > 0 && h > pageHeightPt) {
    const ratio = pageHeightPt / h
    h = pageHeightPt
    w = w * ratio
  }
  return { widthPt: w, heightPt: h }
}

const FirmarPDFDF = () => {
  const [loading, setLoading] = useState(false)
  const [openPreview, setOpenPreview] = useState(false)

  const [p12Info, setP12Info] = useState(null)
  const [validacionResult, setValidacionResult] = useState(null)

  const [pdfPrincipal, setPdfPrincipal] = useState(null)
  const [pdfDoc, setPdfDoc] = useState(null)
  const [p12File, setP12File] = useState(null)
  const [password, setPassword] = useState("")

  // Modo de selección de firma para Gerentes: "CORP" o "MANUAL"
  const [tipoFirmaGerente, setTipoFirmaGerente] = useState("CORP")

  // Control de páginas y visualizador PDF.js
  const [currentPage, setCurrentPage] = useState(1)
  const [maxPages, setMaxPages] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [renderingPage, setRenderingPage] = useState(false)
  const [pageViewportPt, setPageViewportPt] = useState({ width: 595, height: 842 })
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })

  // Referencias para el renderizado y arrastre
  const containerRef = useRef(null)
  const canvasRef = useRef(null)
  const overlayRef = useRef(null)
  const renderTaskRef = useRef(null)
  const isDraggingRef = useRef(false)
  const dragOffsetRef = useRef({ dx: 0, dy: 0 })

  // Modo de estampado: 'SINGLE' o 'MULTI'
  const [stampMode, setStampMode] = useState("SINGLE")

  // Estado para estampado de una sola página (null = sin ubicación definida)
  const [coords, setCoords] = useState(null)

  // Estado para estampado multipágina
  const [multiCoords, setMultiCoords] = useState({})

  // Cuadro de previsualización temporal dentro del modal antes de aceptar
  const [tempStamp, setTempStamp] = useState(null)

  const { data: config = {}, isLoading: configLoading } = useQuery({
    queryKey: ["configFirmarPDF"],
    queryFn: async () => {
      const res = await api.get("/FirmarPDFDF/getConfigFirmarPDF")
      return res.data.data || res.data
    },
    refetchOnWindowFocus: false,
  })

  const isGerente = config.is_gerente || false
  const hasGlobalFirma = config.has_global_firma || false

  // Liberar documento PDF al desmontar
  useEffect(() => {
    return () => {
      if (pdfDoc) {
        pdfDoc.destroy().catch(() => {})
      }
    }
  }, [pdfDoc])

  const handlePdfUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    setPdfPrincipal(file)
    setCurrentPage(1)
    setZoom(1)
    setCoords(null)
    setMultiCoords({})
    setTempStamp(null)

    try {
      const arrayBuffer = await file.arrayBuffer()
      const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer })
      const loadedDoc = await loadingTask.promise
      setPdfDoc((prev) => {
        if (prev) prev.destroy().catch(() => {})
        return loadedDoc
      })
      setMaxPages(loadedDoc.numPages || 1)
    } catch (err) {
      setPdfDoc(null)
      setMaxPages(1)
      showWarning("No se pudo leer la estructura del archivo PDF.")
    }
  }

  const handleOpenPreviewModal = (mode = "SINGLE") => {
    if (!pdfPrincipal || !pdfDoc) return showWarning("Cargue un archivo PDF primero")
    setStampMode(mode)
    setTempStamp(null)
    setZoom(1)
    setOpenPreview(true)
  }

  // Renderizar página actual en <canvas> con tamaño y orientación reales
  const renderCurrentPage = useCallback(async () => {
    if (!openPreview || !pdfDoc || !canvasRef.current) return

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel()
      } catch (e) {}
    }

    setRenderingPage(true)
    try {
      const page = await pdfDoc.getPage(currentPage)
      const baseViewport = page.getViewport({ scale: 1 })

      setPageViewportPt({
        width: baseViewport.width,
        height: baseViewport.height,
      })

      const padding = 32
      const availW = Math.max(300, (containerRef.current?.clientWidth || 820) - padding)
      const availH = Math.max(300, (containerRef.current?.clientHeight || 560) - padding)

      const fitScale = Math.min(availW / baseViewport.width, availH / baseViewport.height)
      const effectiveScale = fitScale * zoom
      const viewport = page.getViewport({ scale: effectiveScale })

      const canvas = canvasRef.current
      if (!canvas) return
      const context = canvas.getContext("2d")
      const dpr = window.devicePixelRatio || 1

      const cssWidth = Math.floor(viewport.width)
      const cssHeight = Math.floor(viewport.height)

      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      canvas.style.width = `${cssWidth}px`
      canvas.style.height = `${cssHeight}px`

      setCanvasSize({ width: cssWidth, height: cssHeight })

      const renderContext = {
        canvasContext: context,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
      }

      const task = page.render(renderContext)
      renderTaskRef.current = task
      await task.promise
    } catch (err) {
      if (err?.name !== "RenderingCancelledException") {
        showWarning("Error al renderizar la página del documento.")
      }
    } finally {
      setRenderingPage(false)
    }
  }, [openPreview, pdfDoc, currentPage, zoom])

  useEffect(() => {
    if (!openPreview) return
    const frameId = requestAnimationFrame(() => {
      renderCurrentPage()
    })
    return () => cancelAnimationFrame(frameId)
  }, [openPreview, renderCurrentPage])

  // --- CÁLCULO DE COORDENADAS RELATIVAS AL DOCUMENTO (TOP-LEFT EN PORCENTAJE 0..1) ---
  const buildStampFromPointer = useCallback(
    (clientX, clientY, offsetPx = { dx: 0, dy: 0 }) => {
      if (!overlayRef.current) return null
      const rect = overlayRef.current.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null

      const { widthPt, heightPt } = getEffectiveStampPt(pageViewportPt.width, pageViewportPt.height)
      const wPct = Math.min(1, widthPt / pageViewportPt.width)
      const hPct = Math.min(1, heightPt / pageViewportPt.height)

      const rawX = clientX - rect.left - offsetPx.dx
      const rawY = clientY - rect.top - offsetPx.dy

      const rawXPct = rawX / rect.width
      const rawYPct = rawY / rect.height

      // Clamping en los 4 bordes para que la firma nunca salga del papel
      const xPct = Math.max(0, Math.min(rawXPct, Math.max(0, 1 - wPct)))
      const yPct = Math.max(0, Math.min(rawYPct, Math.max(0, 1 - hPct)))

      // Respaldo en puntos PDF (origen inferior-izquierdo)
      const ptX = Math.round(xPct * pageViewportPt.width)
      const ptY = Math.round(Math.max(0, pageViewportPt.height - yPct * pageViewportPt.height - heightPt))

      return {
        page: currentPage,
        pageIndex: currentPage - 1,
        xPct,
        yPct,
        wPct,
        hPct,
        ptX,
        ptY,
      }
    },
    [currentPage, pageViewportPt],
  )

  const handleOverlayMouseDown = (e) => {
    if (e.button !== 0) return
    isDraggingRef.current = true
    dragOffsetRef.current = { dx: 0, dy: 0 }
    const nextStamp = buildStampFromPointer(e.clientX, e.clientY, { dx: 0, dy: 0 })
    if (nextStamp) setTempStamp(nextStamp)
  }

  const handleStampMouseDown = (e) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const stampRect = e.currentTarget.getBoundingClientRect()
    isDraggingRef.current = true
    dragOffsetRef.current = {
      dx: e.clientX - stampRect.left,
      dy: e.clientY - stampRect.top,
    }
  }

  const handleOverlayMouseMove = (e) => {
    if (!isDraggingRef.current) return
    const nextStamp = buildStampFromPointer(e.clientX, e.clientY, dragOffsetRef.current)
    if (nextStamp) setTempStamp(nextStamp)
  }

  const handleStopDragging = useCallback(() => {
    isDraggingRef.current = false
  }, [])

  useEffect(() => {
    window.addEventListener("mouseup", handleStopDragging)
    return () => window.removeEventListener("mouseup", handleStopDragging)
  }, [handleStopDragging])

  // Confirmar la ubicación seleccionada
  const handleConfirmLocation = () => {
    if (!tempStamp) return showWarning("Haga clic sobre el documento para definir la ubicación de la firma.")

    const savedStamp = {
      x: tempStamp.ptX,
      y: tempStamp.ptY,
      xPct: tempStamp.xPct,
      yPct: tempStamp.yPct,
      wPct: tempStamp.wPct,
      hPct: tempStamp.hPct,
      page: tempStamp.pageIndex,
      pageNumber: tempStamp.page,
    }

    if (stampMode === "SINGLE") {
      setCoords(savedStamp)
      setOpenPreview(false)
      showWarning(`Firma fijada en Página ${tempStamp.page}.`)
    } else {
      setMultiCoords((prev) => ({
        ...prev,
        [tempStamp.page]: savedStamp,
      }))
      setTempStamp(null)
      showWarning(`Firma fijada. Puede continuar navegando y firmando otras páginas.`)
    }
  }

  // Eliminar firma de una página específica en modo múltiple
  const handleRemovePageCoord = (pageNumber) => {
    setMultiCoords((prev) => {
      const copy = { ...prev }
      delete copy[pageNumber]
      return copy
    })
  }

  const handleFirmarVisual = async () => {
    if (!pdfPrincipal) return showWarning("Debe cargar un documento PDF.")

    const multiList = Object.values(multiCoords)
    const isMultiActive = stampMode === "MULTI" && multiList.length > 0

    if (!isMultiActive && !coords) {
      return showWarning("Debe definir la ubicación de la firma en el documento.")
    }

    if (isGerente && tipoFirmaGerente === "MANUAL" && (!p12File || !password)) {
      return showWarning("Debe cargar su archivo .p12 e ingresar la contraseña.")
    }
    if (!isGerente && !hasGlobalFirma) {
      return showWarning("No existe firma corporativa configurada.")
    }

    const formData = new FormData()
    formData.append("documento", pdfPrincipal)

    if (isMultiActive) {
      formData.append(
        "firmas_coords",
        JSON.stringify(
          multiList.map((m) => ({
            page: m.page,
            x: m.x,
            y: m.y,
            x_pct: m.xPct,
            y_pct: m.yPct,
          })),
        ),
      )
    } else {
      formData.append("x", coords.x)
      formData.append("y", coords.y)
      formData.append("x_pct", coords.xPct)
      formData.append("y_pct", coords.yPct)
      formData.append("page", coords.page)
    }

    if (isGerente && tipoFirmaGerente === "MANUAL" && p12File && password) {
      formData.append("firma", p12File)
      formData.append("password", password)
    }

    if (p12Info && p12Info.sujeto_completo) {
      formData.append("duenoFirma", p12Info.sujeto_completo)
    }

    setLoading(true)
    try {
      let foundToken = ""
      const storages = [localStorage, sessionStorage]

      for (const storage of storages) {
        for (let i = 0; i < storage.length; i++) {
          const val = storage.getItem(storage.key(i))
          if (typeof val === "string" && val.includes(".") && val.split(".").length === 3 && val.includes("eyJ")) {
            foundToken = val
            break
          }
          try {
            const obj = JSON.parse(val)
            if (obj && typeof obj === "object") {
              for (const key in obj) {
                if (typeof obj[key] === "string" && obj[key].split(".").length === 3 && obj[key].includes("eyJ")) {
                  foundToken = obj[key]
                  break
                }
              }
            }
          } catch (e) {}
          if (foundToken) break
        }
        if (foundToken) break
      }

      if (!foundToken && api.defaults?.headers?.common?.Authorization) {
        foundToken = api.defaults.headers.common.Authorization.replace("Bearer ", "")
      }

      if (!foundToken) {
        setLoading(false)
        return showWarning("No se detectó sesión activa. Por favor, recargue la página.")
      }

      const response = await fetchwrapper(`/FirmarPDFDF/firmarDocumentoVisualDF`, {
        method: "POST",
        body: formData,
      })

      if (!response.ok) {
        let errorMsg = "Error técnico al firmar el documento"
        try {
          const errorData = await response.json()
          errorMsg = errorData.message || errorMsg
        } catch (e) {}
        showWarning(errorMsg)
        setLoading(false)
        return
      }

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)

      const link = document.createElement("a")
      link.href = url
      link.setAttribute("download", `DSOFT_FIRMADO_EC_${pdfPrincipal.name}`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
    } catch (err) {
      showWarning("Error de comunicación con el servidor")
    }
    setLoading(false)
  }

  const handleValidarP12 = async () => {
    if (isGerente && tipoFirmaGerente === "MANUAL" && (!p12File || !password)) {
      return showWarning("Debe cargar el archivo .p12 e ingresar la clave")
    }

    const formData = new FormData()
    if (isGerente && tipoFirmaGerente === "MANUAL" && p12File && password) {
      formData.append("firma", p12File)
      formData.append("password", password)
    }

    setLoading(true)
    try {
      const res = await api.post("/FirmarPDFDF/validarFirmaP12", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      if (res.data && res.data.success) setP12Info(res.data.data)
    } catch (err) {}
    setLoading(false)
  }

  const handleVerificarDocumento = async () => {
    if (!pdfPrincipal) return showWarning("Cargue el PDF firmado")
    const formData = new FormData()
    formData.append("documento", pdfPrincipal)

    setLoading(true)
    try {
      const res = await api.post("/FirmarPDFDF/verificarFirmaPDF", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      if (res.data && res.data.success) setValidacionResult(res.data.data)
    } catch (err) {}
    setLoading(false)
  }

  const totalPaginasFirmadas = Object.keys(multiCoords).length

  // Renderizado reutilizable del recuadro de sello (porcentaje relativo al canvas)
  const renderStampBox = (stamp, isTemporary) => {
    const color = isTemporary ? "#196C87" : "#2e7d32"
    return (
      <Box
        onMouseDown={isTemporary ? handleStampMouseDown : undefined}
        sx={{
          position: "absolute",
          left: `${stamp.xPct * 100}%`,
          top: `${stamp.yPct * 100}%`,
          width: `${stamp.wPct * 100}%`,
          height: `${stamp.hPct * 100}%`,
          border: isTemporary ? `2px dashed ${color}` : `2px solid ${color}`,
          backgroundColor: isTemporary ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.95)",
          boxShadow: "0 4px 10px rgba(0,0,0,0.3)",
          borderRadius: "4px",
          display: "flex",
          alignItems: "center",
          padding: "2px 4px",
          boxSizing: "border-box",
          zIndex: isTemporary ? 10 : 9,
          cursor: isTemporary ? "move" : "default",
          pointerEvents: isTemporary ? "auto" : "none",
          userSelect: "none",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            height: "85%",
            aspectRatio: "1 / 1",
            border: `1px solid ${color}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            mr: 0.75,
            flexShrink: 0,
          }}
        >
          <QrCode2Icon sx={{ fontSize: "clamp(14px, 2vw, 26px)", color }} />
        </Box>
        <Box sx={{ overflow: "hidden", lineHeight: 1.1 }}>
          <Typography
            variant="caption"
            sx={{ fontSize: "clamp(6px, 0.75vw, 8px)", display: "block", color: "#555", whiteSpace: "nowrap" }}
          >
            Firmado electrónicamente por:
          </Typography>
          <Typography
            variant="caption"
            sx={{
              fontSize: "clamp(7px, 0.85vw, 9px)",
              fontWeight: "bold",
              color: isTemporary ? "#000" : color,
              whiteSpace: "nowrap",
            }}
          >
            {isTemporary ? "FIRMA ELECTRÓNICA" : "FIRMA FIJADA"}
          </Typography>
        </Box>
      </Box>
    )
  }

  return (
    <ThemeProvider theme={theme}>
      <Header />
      <div className="main main-app p-3 p-lg-4">
        <BackIcon />
        <CustomBackdrop isLoading={loading || configLoading} />

        {/* MODAL DE UBICACIÓN INTERACTIVA DE FIRMA */}
        <Dialog open={openPreview} onClose={() => setOpenPreview(false)} maxWidth="md" fullWidth>
          <DialogTitle
            sx={{
              bgcolor: "#196C87",
              color: "white",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 1,
            }}
          >
            <Typography variant="h6">
              {stampMode === "MULTI" ? "Estampado Multipágina" : "Ubicación de Firma"} - Página {currentPage} de{" "}
              {maxPages}
            </Typography>
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Tooltip title="Alejar">
                <span>
                  <IconButton
                    color="inherit"
                    size="small"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    disabled={zoom <= 0.5}
                  >
                    <ZoomOutIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="Ajustar a ventana">
                <IconButton color="inherit" size="small" onClick={() => setZoom(1)}>
                  <FitScreenIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Acercar">
                <span>
                  <IconButton
                    color="inherit"
                    size="small"
                    onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                    disabled={zoom >= 2.5}
                  >
                    <ZoomInIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
              <Typography variant="caption" sx={{ mx: 1, minWidth: "38px", textAlign: "center" }}>
                {Math.round(zoom * 100)}%
              </Typography>
              <IconButton
                color="inherit"
                size="small"
                onClick={() => {
                  setCurrentPage((p) => Math.max(1, p - 1))
                  setTempStamp(null)
                }}
                disabled={currentPage <= 1}
              >
                <ArrowBackIosIcon fontSize="small" />
              </IconButton>
              <IconButton
                color="inherit"
                size="small"
                onClick={() => {
                  setCurrentPage((p) => Math.min(maxPages, p + 1))
                  setTempStamp(null)
                }}
                disabled={currentPage >= maxPages}
              >
                <ArrowForwardIosIcon fontSize="small" />
              </IconButton>
            </Stack>
          </DialogTitle>
          <DialogContent
            ref={containerRef}
            sx={{
              p: 2,
              height: "75vh",
              position: "relative",
              overflow: "auto",
              backgroundColor: "#525659",
              display: "flex",
              justifyContent: "center",
              alignItems: "flex-start",
            }}
          >
            {/* Contenedor ajustado exactamente al tamaño del canvas del PDF */}
            <Box
              ref={overlayRef}
              onMouseDown={handleOverlayMouseDown}
              onMouseMove={handleOverlayMouseMove}
              sx={{
                position: "relative",
                display: "inline-block",
                width: canvasSize.width > 0 ? `${canvasSize.width}px` : "auto",
                height: canvasSize.height > 0 ? `${canvasSize.height}px` : "auto",
                margin: "auto",
                cursor: "crosshair",
                boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
                backgroundColor: "#ffffff",
                userSelect: "none",
              }}
            >
              <canvas ref={canvasRef} style={{ display: "block" }} />

              {renderingPage && (
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: "rgba(255,255,255,0.6)",
                    zIndex: 20,
                  }}
                >
                  <CircularProgress size={36} />
                </Box>
              )}

              {/* PREVISUALIZACIÓN TEMPORAL (ARRASTRABLE) */}
              {tempStamp && tempStamp.page === currentPage && renderStampBox(tempStamp, true)}

              {/* FIRMA FIJADA EN ESTA PÁGINA (MODO MULTI) */}
              {stampMode === "MULTI" &&
                multiCoords[currentPage] &&
                !tempStamp &&
                renderStampBox(multiCoords[currentPage], false)}

              {/* FIRMA FIJADA (MODO SINGLE) */}
              {stampMode === "SINGLE" &&
                coords &&
                coords.page === currentPage - 1 &&
                !tempStamp &&
                renderStampBox(coords, false)}
            </Box>
          </DialogContent>
          <DialogActions sx={{ p: 2, justifyContent: "space-between" }}>
            <Button onClick={() => setOpenPreview(false)} color="inherit">
              {stampMode === "MULTI" ? "Listo / Cerrar" : "Cancelar"}
            </Button>
            <Button
              variant="contained"
              color="primary"
              startIcon={<CheckCircleOutlineIcon />}
              onClick={handleConfirmLocation}
              disabled={!tempStamp}
            >
              Aceptar y Fijar Ubicación
            </Button>
          </DialogActions>
        </Dialog>

        <Box sx={StyledRootStyles}>
          <Typography variant="h4" sx={{ textAlign: "center", mb: 4, fontWeight: "bold", color: "#196C87" }}>
            FIRMA ELECTRÓNICA DSOFT
          </Typography>
          <Stack spacing={3}>
            {/* --- 1. FIRMAR PDF --- */}
            <Accordion defaultExpanded>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1}>
                  <QrCode2Icon color="primary" />
                  <Typography sx={{ fontWeight: "bold" }}>1. FIRMAR DOCUMENTO</Typography>
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Grid container spacing={3}>
                  <Grid item xs={12}>
                    <Button
                      variant="outlined"
                      component="label"
                      fullWidth
                      startIcon={<CloudUploadIcon />}
                      sx={{ height: "56px", borderStyle: "dashed" }}
                    >
                      {pdfPrincipal ? pdfPrincipal.name : "Subir PDF a Firmar"}
                      <input type="file" hidden accept=".pdf" onChange={handlePdfUpload} />
                    </Button>
                  </Grid>

                  {/* OPCIÓN PARA GERENTES: SELECCIÓN DE FIRMA CORPORATIVA O MANUAL */}
                  {isGerente && (
                    <Grid item xs={12}>
                      <MuiPaper variant="outlined" sx={{ p: 2, bgcolor: "#fafafa" }}>
                        <FormControl component="fieldset">
                          <FormLabel component="legend" sx={{ fontWeight: "bold", color: "#196C87" }}>
                            Origen de la Firma Electrónica:
                          </FormLabel>
                          <RadioGroup
                            row
                            value={tipoFirmaGerente}
                            onChange={(e) => setTipoFirmaGerente(e.target.value)}
                          >
                            <FormControlLabel
                              value="CORP"
                              control={<Radio />}
                              label="Firma Electrónica Corporativa configurada"
                            />
                            <FormControlLabel
                              value="MANUAL"
                              control={<Radio />}
                              label="Cargar Firma diferente (.p12 manual)"
                            />
                          </RadioGroup>
                        </FormControl>
                      </MuiPaper>
                    </Grid>
                  )}

                  {/* CARGA MANUAL SI ES GERENTE Y ELIGIÓ MANUAL */}
                  {isGerente && tipoFirmaGerente === "MANUAL" && (
                    <>
                      <Grid item xs={12} md={6}>
                        <Button variant="outlined" component="label" fullWidth sx={{ height: "56px" }}>
                          {p12File ? p12File.name : "Cargar Archivo .p12"}
                          <input
                            type="file"
                            hidden
                            accept=".p12,.pfx"
                            onChange={(e) => setP12File(e.target.files[0])}
                          />
                        </Button>
                      </Grid>
                      <Grid item xs={12} md={6}>
                        <TextField
                          fullWidth
                          label="Clave de Firma"
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </Grid>
                    </>
                  )}

                  {/* MENSAJE PARA USUARIO NORMAL O GERENTE EN MODO CORPORATIVO */}
                  {(!isGerente || (isGerente && tipoFirmaGerente === "CORP")) && (
                    <Grid item xs={12}>
                      <Alert severity={hasGlobalFirma ? "success" : "warning"}>
                        {hasGlobalFirma
                          ? "El sistema utilizará la Firma Electrónica Corporativa configurada."
                          : "No existe una Firma Corporativa configurada en esta localidad. Contacte al administrador."}
                      </Alert>
                    </Grid>
                  )}

                  {/* BOTONES DE DEFINICIÓN DE COORDENADAS */}
                  <Grid item xs={12} md={6}>
                    <Button
                      variant="contained"
                      color="info"
                      fullWidth
                      sx={{ height: "56px" }}
                      disabled={!pdfPrincipal || !pdfDoc}
                      onClick={() => handleOpenPreviewModal("SINGLE")}
                    >
                      UBICAR FIRMA EN UNA PÁGINA
                    </Button>
                  </Grid>

                  <Grid item xs={12} md={6}>
                    <Button
                      variant="contained"
                      color="secondary"
                      fullWidth
                      startIcon={<LayersIcon />}
                      sx={{ height: "56px" }}
                      disabled={!pdfPrincipal || !pdfDoc}
                      onClick={() => handleOpenPreviewModal("MULTI")}
                    >
                      UBICAR FIRMAS EN MÚLTIPLES PÁGINAS
                    </Button>
                  </Grid>

                  {/* RESUMEN DE UBICACIÓN */}
                  <Grid item xs={12}>
                    {stampMode === "SINGLE" && coords && (
                      <Alert severity="info">
                        Firma individual configurada para estamparse en <b>Página {coords.page + 1}</b>.
                      </Alert>
                    )}

                    {stampMode === "MULTI" && totalPaginasFirmadas > 0 && (
                      <MuiPaper variant="outlined" sx={{ p: 2, bgcolor: "#f1f8e9" }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: "bold", mb: 1, color: "#2e7d32" }}>
                          Páginas seleccionadas para firmar ({totalPaginasFirmadas}):
                        </Typography>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                          {Object.values(multiCoords).map((m) => (
                            <Chip
                              key={m.pageNumber}
                              label={`Página ${m.pageNumber}`}
                              color="success"
                              onDelete={() => handleRemovePageCoord(m.pageNumber)}
                            />
                          ))}
                        </Stack>
                      </MuiPaper>
                    )}
                  </Grid>

                  {/* BOTÓN FINAL DE GENERACIÓN */}
                  <Grid item xs={12}>
                    <Button
                      variant="contained"
                      fullWidth
                      size="large"
                      onClick={handleFirmarVisual}
                      disabled={
                        !pdfPrincipal ||
                        (stampMode === "SINGLE" && !coords) ||
                        (stampMode === "MULTI" && totalPaginasFirmadas === 0) ||
                        (!isGerente && !hasGlobalFirma) ||
                        (isGerente && tipoFirmaGerente === "MANUAL" && (!password || !p12File))
                      }
                      sx={{ height: "56px", fontWeight: "bold" }}
                    >
                      GENERAR DOCUMENTO FIRMADO
                    </Button>
                  </Grid>
                </Grid>
              </AccordionDetails>
            </Accordion>

            {/* --- 2. VALIDAR --- */}
            <Accordion>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1}>
                  <VerifiedUserIcon color="primary" />
                  <Typography sx={{ fontWeight: "bold" }}>2. VALIDAR VIGENCIA DE FIRMA (.P12)</Typography>
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Grid container spacing={2}>
                  {isGerente && tipoFirmaGerente === "MANUAL" ? (
                    <>
                      <Grid item xs={12} md={5}>
                        <Button variant="outlined" component="label" fullWidth sx={{ height: "56px" }}>
                          {p12File ? p12File.name : "Seleccionar .p12"}
                          <input
                            type="file"
                            hidden
                            accept=".p12,.pfx"
                            onChange={(e) => setP12File(e.target.files[0])}
                          />
                        </Button>
                      </Grid>
                      <Grid item xs={12} md={4}>
                        <TextField
                          fullWidth
                          label="Clave de Validación"
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </Grid>
                    </>
                  ) : (
                    <Grid item xs={12} md={9}>
                      <Alert
                        severity={hasGlobalFirma ? "info" : "warning"}
                        sx={{ height: "100%", display: "flex", alignItems: "center" }}
                      >
                        {hasGlobalFirma
                          ? "Validación de la Firma Electrónica Corporativa."
                          : "Sin Firma Corporativa disponible."}
                      </Alert>
                    </Grid>
                  )}

                  <Grid item xs={12} md={3}>
                    <Button
                      variant="contained"
                      fullWidth
                      sx={{ height: "56px" }}
                      onClick={handleValidarP12}
                      disabled={
                        (!isGerente && !hasGlobalFirma) ||
                        (isGerente && tipoFirmaGerente === "MANUAL" && (!p12File || !password))
                      }
                    >
                      VERIFICAR
                    </Button>
                  </Grid>
                </Grid>

                {p12Info && (
                  <MuiPaper variant="outlined" sx={{ mt: 3, p: 3, bgcolor: "#ffffff", border: "1px solid #cbd5e0" }}>
                    <Typography
                      variant="subtitle1"
                      sx={{ fontWeight: "bold", mb: 2, textAlign: "center", borderBottom: "1px solid #eee", pb: 1 }}
                    >
                      RESULTADOS DE VERIFICACIÓN
                    </Typography>
                    <Grid container spacing={1}>
                      <Grid item xs={12}>
                        <Typography variant="body2">
                          <b>Emitido por:</b> {p12Info.emitido_por}
                        </Typography>
                      </Grid>
                      <Grid item xs={12}>
                        <Typography variant="body2">
                          <b>Titular:</b> {p12Info.sujeto_completo}
                        </Typography>
                      </Grid>
                      <Grid item xs={12}>
                        <Typography variant="body2">
                          <b>Emisión:</b> {p12Info.valido_desde}
                        </Typography>
                      </Grid>
                      <Grid item xs={12}>
                        <Typography variant="body2">
                          <b>Expiración:</b> {p12Info.valido_hasta}
                        </Typography>
                      </Grid>
                      <Grid item xs={6}>
                        <Typography variant="body2">
                          <b>Expirado:</b>{" "}
                          <span style={{ color: p12Info.expirado === "SÍ" ? "red" : "green", fontWeight: "bold" }}>
                            {p12Info.expirado}
                          </span>
                        </Typography>
                      </Grid>
                      <Grid item xs={6}>
                        <Typography variant="body2">
                          <b>Revocado:</b> {p12Info.revocado}
                        </Typography>
                      </Grid>
                    </Grid>
                  </MuiPaper>
                )}
              </AccordionDetails>
            </Accordion>

            {/* --- 3. ANALIZAR --- */}
            <Accordion>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1}>
                  <FilePresentIcon color="primary" />
                  <Typography sx={{ fontWeight: "bold" }}>3. ANALIZAR INTEGRIDAD DE DOCUMENTO</Typography>
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Grid container spacing={2}>
                  <Grid item xs={12} md={9}>
                    <Button variant="outlined" component="label" fullWidth startIcon={<FilePresentIcon />}>
                      {pdfPrincipal ? pdfPrincipal.name : "Subir PDF firmado"}
                      <input type="file" hidden accept=".pdf" onChange={(e) => setPdfPrincipal(e.target.files[0])} />
                    </Button>
                  </Grid>
                  <Grid item xs={12} md={3}>
                    <Button variant="contained" fullWidth onClick={handleVerificarDocumento} disabled={!pdfPrincipal}>
                      ANALIZAR
                    </Button>
                  </Grid>
                </Grid>
                {validacionResult && (
                  <Box sx={{ mt: 3 }}>
                    <Typography variant="subtitle2" sx={{ mb: 2 }}>
                      <b>Total firmantes:</b> {validacionResult.total_firmas}
                    </Typography>
                    <TableContainer component={MuiPaper} variant="outlined" sx={{ overflowX: "auto" }}>
                      <Table size="small">
                        <TableHead sx={{ bgcolor: "#f4f6f8" }}>
                          <TableRow>
                            <TableCell>Cédula / Nombres</TableCell>
                            <TableCell>Razón</TableCell>
                            <TableCell>Fecha Firmado</TableCell>
                            <TableCell>Entidad</TableCell>
                            <TableCell>Emisión</TableCell>
                            <TableCell>Expiración</TableCell>
                            <TableCell>Válido</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {validacionResult.detalles?.map((f, i) => (
                            <TableRow key={i}>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.nombres}</TableCell>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.razon_loc}</TableCell>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.fecha_firmado}</TableCell>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.entidad}</TableCell>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.emision}</TableCell>
                              <TableCell sx={{ whiteSpace: "pre-line" }}>{f.expiracion}</TableCell>
                              <TableCell align="center">
                                {f.valido ? (
                                  <CheckIcon sx={{ color: "green" }} />
                                ) : (
                                  <HighlightOffIcon sx={{ color: "red" }} />
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          </Stack>
        </Box>
      </div>
    </ThemeProvider>
  )
}
export default FirmarPDFDF
