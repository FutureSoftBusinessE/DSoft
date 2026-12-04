import React, { useContext } from "react"
import Header from "../../layouts/Header"
import { createTheme, ThemeProvider } from "@mui/material/styles"
import { Box, Chip } from "@mui/material"
import BackIcon from "../../components/BackIcon"
import { useNavigate } from "react-router-dom"
import CustomConditionalActionsTableServer from "../../components/CustomConditionalActionsTableServerSide"
import { GlobalContext } from "../../contexts/GlobalContext"
import getIconComponent from "../utils/getIconComponent"
import {
  handleExportDataPdfLGScreen,
  handleExportDataPdfSMScreen,
  handleAllExportDataCSV,
} from "../utils/reactTableActions/exportToolbarActions"

const StyledRootStyles = {
  display: "flex",
  flexDirection: "column",
  marginTop: "64px",
  flexGrow: 1,
  padding: "0 16px",
  height: "100vh",
}

const theme = createTheme({
  palette: {
    primary: {
      main: "#196C87",
    },
    secondary: {
      main: "#196C87",
    },
  },
})

const AprobacionContraCliDF = () => {
  const navigate = useNavigate()
  const { selectedMenuInfo } = useContext(GlobalContext)

  return (
    <ThemeProvider theme={theme}>
      <Header />
      <div className="main main-app p-3 p-lg-4">
        <BackIcon />
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            margin: "0 30px 30px 30px",
            fontSize: "25px",
            textAlign: "center",
          }}
        >
          <b>Aprobación y Renovación de Contratos de Clientes</b>
        </div>

        <Box sx={StyledRootStyles}>
          <CustomConditionalActionsTableServer
            endpoint="/AprobacionContraCliDF/getAllAprobacionContraCliDF"
            errorMsgFilterSearch="Error al cargar el listado de contratos"
            queryKeyModal="AprobacionContraCliDF"
            perPage={10}
            rowActionsWidthTable={140}
            rowActions={(row) => {
              const barraAcciones = selectedMenuInfo?.data?.barraAcciones || []

              const activarAction = barraAcciones.find(
                (action) => action?.acccaption?.trim().toUpperCase() === "ACTIVAR",
              )
              const renovarAction = barraAcciones.find(
                (action) => action?.acccaption?.trim().toUpperCase() === "RENOVAR",
              )
              const consultarAction = barraAcciones.find(
                (action) => action?.acccaption?.trim().toUpperCase() === "CONSULTAR",
              )

              const status = row?.original?.constatus
              const yaRenovado = Boolean(row?.original?.concodrenovado)
              const actions = []

              if (activarAction && status === "P") {
                actions.push({
                  label: activarAction?.acccaption || "Activar",
                  key: "ACTIVAR",
                  icon: getIconComponent(activarAction?.accnameicono, activarAction?.acctipoico),
                  onClick: (r) => navigate("activar", { state: r.original }),
                })
              }

              if (renovarAction && (status === "A" || status === "I") && !yaRenovado) {
                actions.push({
                  label: renovarAction?.acccaption || "Renovar",
                  key: "RENOVAR",
                  icon: getIconComponent(renovarAction?.accnameicono, renovarAction?.acctipoico),
                  onClick: (r) => navigate("renovar", { state: r.original }),
                })
              }

              if (consultarAction && (status !== "P" || !activarAction)) {
                actions.push({
                  label: consultarAction?.acccaption || "Consultar",
                  key: "CONSULTAR",
                  icon: getIconComponent(consultarAction?.accnameicono, consultarAction?.acctipoico),
                  onClick: (r) => navigate("activar", { state: r.original }),
                })
              }

              return actions
            }}
            topToolbarCustomActions={({ table, device }) => {
              const barraAcciones = selectedMenuInfo?.data?.barraAcciones || []
              const exportarAction = barraAcciones.find(
                (action) => action?.acccaption?.trim().toUpperCase() === "EXPORTAR",
              )

              const toolbarActions = []

              if (exportarAction) {
                toolbarActions.push({
                  type: "dropdown",
                  label: exportarAction?.acccaption,
                  key: "exportarDropdown",
                  icon: getIconComponent(exportarAction?.accnameicono, exportarAction?.acctipoico),
                  actions: [
                    {
                      label: "Exportar PDF",
                      key: "exportarPDF",
                      icon: getIconComponent(exportarAction?.accnameicono, exportarAction?.acctipoico),
                      onClick: ({ columns, data }) => {
                        const title = "Reporte de Aprobación y Renovación de Contratos"
                        if (device === "sm") {
                          return handleExportDataPdfSMScreen(
                            columns,
                            data,
                            title,
                            `${title} ${new Date().toLocaleString()}`,
                          )
                        }
                        handleExportDataPdfLGScreen(
                          columns,
                          table.getCoreRowModel().rows,
                          title,
                          `${title} ${new Date().toLocaleString()}`,
                        )
                      },
                    },
                    {
                      label: "Exportar CSV",
                      key: "exportarCSV",
                      icon: getIconComponent(exportarAction?.accnameicono, exportarAction?.acctipoico),
                      onClick: ({ data }) =>
                        handleAllExportDataCSV(data, `Aprobacion_Contratos_${new Date().toLocaleString()}`),
                    },
                  ],
                })
              }

              return toolbarActions
            }}
            columnsTable={[
              {
                accessorKey: "concodcontrato",
                header: "Nº Contrato",
                size: 140,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "clicodigo",
                header: "Cód. Cliente",
                size: 100,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "clinombre",
                header: "Cliente",
                size: 220,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "condescri",
                header: "Descripción",
                size: 220,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "confecinicio",
                header: "F. Inicio",
                size: 110,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "confecfin",
                header: "F. Fin",
                size: 110,
                Cell: ({ cell }) => <span>{cell.getValue()}</span>,
              },
              {
                accessorKey: "convalor",
                header: "Valor",
                size: 100,
                Cell: ({ cell }) => <span>${Number(cell.getValue() || 0).toFixed(2)}</span>,
              },
              {
                accessorKey: "constatus",
                header: "Estado",
                size: 115,
                Cell: ({ cell }) => {
                  const status = cell.getValue()
                  if (status === "P") return <Chip label="PENDIENTE" color="warning" size="small" />
                  if (status === "A") return <Chip label="ACTIVO" color="success" size="small" />
                  if (status === "I") return <Chip label="INACTIVO" color="default" size="small" />
                  return <span>{status}</span>
                },
              },
              {
                accessorKey: "concodrenovado",
                header: "Renovado Con",
                size: 140,
                Cell: ({ cell }) => <span>{cell.getValue() || "-"}</span>,
              },
            ]}
          />
        </Box>
      </div>
    </ThemeProvider>
  )
}

export default AprobacionContraCliDF
