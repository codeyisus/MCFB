import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js";

// ✅ FUNCIONES AUXILIARES PARA FORMATEAR NOMBRES
const formatNameForBackend = (name) => {
  if (!name) return "";
  return name.replace(/\s+/g, "_").trim();
};

const formatNameForDisplay = (name) => {
  if (!name) return "";
  return name.replace(/_/g, " ").trim();
};

// Función para calcular unidades de Bill basadas en cantidad de subclientes
function calcularUnidadesPorSubclientes(clients) {
  if (!clients || !Array.isArray(clients)) return 0;

  const cantidadSubclientes = clients.length;

  if (cantidadSubclientes === 0) return 0;
  if (cantidadSubclientes === 1) return 10;
  if (cantidadSubclientes === 2) return 20;
  if (cantidadSubclientes === 3) return 30;
  if (cantidadSubclientes === 4) return 40;
  if (cantidadSubclientes === 5) return 50;
  return 60; // 6 o más subclientes
}

// Nueva función para calcular unidades de Upload Notes basadas en cantidad de clientes
function calcularUnidadesUploadNotes(clients) {
  if (!clients || !Array.isArray(clients)) return 0;

  const cantidadSubclientes = clients.length;

  if (cantidadSubclientes === 0) return 0;
  if (cantidadSubclientes <= 5) return 10;
  return 20; // 6 o más subclientes
}

// ✅ FUNCIÓN MODIFICADA: Extraer el nombre original del documento (sin fecha y cliente)
function extraerNombreOriginal(documentName) {
  // El formato es: YYYYMMDD-Cliente-NombreOriginal
  // Ejemplo: "20241101-MiCliente-InformeTerapia.pdf" → "InformeTerapia"

  // Dividir por guiones
  const parts = documentName.split("-");

  // Si tiene al menos 3 partes (fecha, cliente, nombre), devolver la última
  if (parts.length >= 3) {
    // Unir las partes restantes por si el nombre original tenía guiones
    // ✅ FORMATEAR para comparación consistente
    const nombreOriginal = parts.slice(2).join("-");
    return formatNameForBackend(nombreOriginal);
  }

  // Si no sigue el formato esperado, devolver el nombre completo formateado
  return formatNameForBackend(documentName);
}

// ✅ FUNCIÓN MODIFICADA: Buscar documento en todos los años/meses de ID_List
async function buscarDocumentoEnTodosMeses(idListDoc, nombreOriginal) {
  if (!idListDoc || !idListDoc.ids) return null;

  // Recorrer todos los años
  for (const [year, months] of Object.entries(idListDoc.ids)) {
    // Recorrer todos los meses del año
    for (const [month, documents] of Object.entries(months)) {
      // Buscar el documento por nombre original en este mes
      for (const [storedDocumentName, documentId] of Object.entries(
        documents
      )) {
        const storedNombreOriginal = extraerNombreOriginal(storedDocumentName);
        // ✅ COMPARAR nombres formateados consistentemente
        if (storedNombreOriginal === nombreOriginal) {
          return {
            documentId: documentId,
            year: year.replace("year_", ""),
            month: month.replace("month_", ""),
            fullDocumentName: storedDocumentName,
          };
        }
      }
    }
  }

  return null;
}

export async function uploadDocuments(req, res) {
  try {
    const { documentos, formulario } = req.body.clientData;

    if (!documentos || !formulario) {
      return res.status(400).json({
        success: false,
        message: "Datos incompletos. Se requieren 'documentos' y 'formulario'",
      });
    }

    const { year, month, selectedClient, weDoTheBill, weUploadToSystem } =
      formulario;

    if (!year || !month || !selectedClient) {
      return res.status(400).json({
        success: false,
        message:
          "Datos del formulario incompletos. Se requieren year, month y selectedClient",
      });
    }

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");
    const clientsCollection = database.collection("Clients");
    const idListCollection = database.collection("ID_List");

    const clientDoc = await clientsCollection.findOne({
      _id: new ObjectId(selectedClient),
    });

    if (!clientDoc) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    // ✅ OBTENER NOMBRE DEL CLIENTE FORMATEADO PARA BACKEND
    const clientNameForBackend = formatNameForBackend(clientDoc.name);

    const messages = [];
    const documentsProcessed = [];
    const documentsWithErrors = [];
    const documentsSkipped = [];
    const insertedDocumentIds = [];

    const idListFilter = { collection_name: "Documentation" };
    let idListDoc = await idListCollection.findOne(idListFilter);

    if (!idListDoc) {
      idListDoc = {
        collection_name: "Documentation",
        ids: {},
      };
      await idListCollection.insertOne(idListDoc);
    }

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;

    for (const documento of documentos) {
      const { fileName, clients, totalUnits, fecha } = documento;

      // ✅ OBTENER AÑO, MES Y DÍA DEL PARÁMETRO FECHA PARA EL NOMBRE
      let yearForName, monthForName, dayForName;

      if (fecha && typeof fecha === "string") {
        const fechaParts = fecha.split("-");
        if (fechaParts.length === 3) {
          yearForName = fechaParts[0];
          monthForName = fechaParts[1];
          dayForName = fechaParts[2];
        } else {
          yearForName = year;
          monthForName = month;
          dayForName = "01";
          messages.push(
            `Fecha inválida para "${fileName}", usando día 01 por defecto`
          );
        }
      } else {
        yearForName = year;
        monthForName = month;
        dayForName = "01";
        messages.push(
          `No hay fecha para "${fileName}", usando día 01 por defecto`
        );
      }

      monthForName = monthForName.padStart(2, "0");
      dayForName = dayForName.padStart(2, "0");

      // ✅ MODIFICACIÓN: FORMATEAR NOMBRE DEL DOCUMENTO PARA BACKEND
      const fileNameForBackend = formatNameForBackend(
        fileName.replace(/\.[^/.]+$/, "")
      );
      const documentName = `${yearForName}${monthForName}${dayForName}-${clientNameForBackend}-${fileNameForBackend}`;

      // ✅ MODIFICACIÓN: EXTRAER NOMBRE ORIGINAL Y BUSCAR EN TODOS LOS MESES/AÑOS
      const nombreOriginal = extraerNombreOriginal(documentName);

      // Buscar si ya existe un documento con el mismo nombre original en cualquier mes/año
      const existingDocumentInfo = await buscarDocumentoEnTodosMeses(
        idListDoc,
        nombreOriginal
      );

      if (existingDocumentInfo) {
        documentsSkipped.push(documentName);
        messages.push(
          `❌ El documento "${fileName}" ya existe en la base de datos (subido en ${
            existingDocumentInfo.month
          }/${existingDocumentInfo.year} como "${formatNameForDisplay(
            existingDocumentInfo.fullDocumentName
          )}")`
        );
        continue;
      }

      const notesObject = {};
      let cantidadSubclientes = 0;

      if (clients && Array.isArray(clients)) {
        cantidadSubclientes = clients.length;
        clients.forEach((clientUnit) => {
          if (clientUnit.name && clientUnit.units) {
            // ✅ FORMATEAR NOMBRES DE SUBCLIENTES PARA BACKEND
            const clientUnitNameForBackend = formatNameForBackend(
              clientUnit.name
            );
            notesObject[clientUnitNameForBackend] = clientUnit.units;
          }
        });
      }

      const docType = fileName.toLowerCase().includes("terapia")
        ? "Terapia"
        : "Bill";

      // ✅ CALCULAR UNIDADES PARA BILL (weDoTheBill)
      const unidadesBill = calcularUnidadesPorSubclientes(clients);

      // ✅ CALCULAR UNIDADES PARA UPLOAD NOTES (weUploadToSystem)
      const unidadesUploadNotes = calcularUnidadesUploadNotes(clients);

      const newDocument = {
        name: documentName, // ✅ Nombre ya formateado para backend
        year: year,
        month: month,
        day: dayForName,
        doc_type: docType,
        client: clientNameForBackend, // ✅ Nombre del cliente formateado para backend
        notes: notesObject, // ✅ Nombres de subclientes formateados para backend
        bill: totalUnits || 0,
        unidades_cobro_bill: unidadesBill,
        unidades_cobro_upload_notes: unidadesUploadNotes,
        cantidad_subclientes: cantidadSubclientes,
        open: 50,
        spr: 25,
        link: "",
        we_do_the_bill: weDoTheBill || false,
        upload_to_system: weUploadToSystem || false,
        fecha_original: fecha,
        created_at: new Date(),
        updated_at: new Date(),
      };

      try {
        const result = await documentationCollection.insertOne(newDocument);

        if (result.insertedId) {
          // ✅ MODIFICACIÓN: Guardar en ID_List usando la estructura año/mes pero verificando duplicados globales
          await idListCollection.updateOne(idListFilter, {
            $set: {
              [`ids.${yearField}.${monthField}.${documentName}`]:
                result.insertedId,
            },
          });

          documentsProcessed.push(documentName);
          insertedDocumentIds.push(result.insertedId);
          messages.push(
            `✅ Documento "${formatNameForDisplay(
              documentName
            )}" agregado correctamente`
          );

          // ✅ CORRECCIÓN: ACTUALIZAR LA COLECCIÓN CLIENTS SIN SOBRESCRIBIR
          try {
            const yearPath = `year_${year}`;
            const monthPath = `month_${month.padStart(2, "0")}`;
            const documentsPath = `${yearPath}.${monthPath}.documents`;

            // VERIFICAR SI LA ESTRUCTURA EXISTE SIN SOBRESCRIBIR
            const clientWithStructure = await clientsCollection.findOne({
              _id: new ObjectId(selectedClient),
              [documentsPath]: { $exists: true },
            });

            if (clientWithStructure) {
              // Si la estructura existe, usar $addToSet para agregar solo documentos nuevos
              const updateResult = await clientsCollection.updateOne(
                { _id: new ObjectId(selectedClient) },
                {
                  $addToSet: {
                    [documentsPath]: result.insertedId,
                  },
                  $set: {
                    updated_at: new Date(),
                  },
                }
              );

              if (updateResult.modifiedCount > 0) {
                messages.push(
                  `✅ Documento agregado al cliente "${formatNameForDisplay(
                    clientDoc.name
                  )}"`
                );
              } else {
                // Si no se modificó, puede ser porque el documento ya estaba en el array
                messages.push(
                  `ℹ️ El documento ya estaba en el array del cliente`
                );
              }
            } else {
              // ✅ CORRECCIÓN: Crear solo la estructura necesaria SIN SOBRESCRIBIR
              // Primero verificar si existe el año
              const yearExists = clientDoc[yearPath] !== undefined;

              if (!yearExists) {
                // Si no existe el año, crearlo
                await clientsCollection.updateOne(
                  { _id: new ObjectId(selectedClient) },
                  {
                    $set: {
                      [yearPath]: {},
                      updated_at: new Date(),
                    },
                  }
                );
              }

              // Luego verificar si existe el mes
              const monthExists =
                clientDoc[yearPath]?.[monthPath] !== undefined;

              if (!monthExists) {
                // Si no existe el mes, crearlo
                await clientsCollection.updateOne(
                  { _id: new ObjectId(selectedClient) },
                  {
                    $set: {
                      [`${yearPath}.${monthPath}`]: {
                        documents: [result.insertedId],
                      },
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Estructura de mes ${monthPath} creada para cliente "${formatNameForDisplay(
                    clientDoc.name
                  )}"`
                );
              } else {
                // Si el mes existe, agregar el documento al array
                await clientsCollection.updateOne(
                  { _id: new ObjectId(selectedClient) },
                  {
                    $addToSet: {
                      [documentsPath]: result.insertedId,
                    },
                    $set: {
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Documento agregado al mes existente ${monthPath} del cliente "${formatNameForDisplay(
                    clientDoc.name
                  )}"`
                );
              }
            }

            // ✅ CREAR TRABAJOS EN DOIT_WORK SIN SOBRESCRIBIR
            const doitWorkUpdates = [];

            // 1. TRABAJO BILL: Si weDoTheBill es true
            if (weDoTheBill && unidadesBill > 0) {
              const billStructure = {
                bill: {
                  units: unidadesBill,
                  worker: "",
                  state: "unpaid",
                },
              };
              doitWorkUpdates.push({
                path: `${yearPath}.${monthPath}.doit_work.${documentName}.bill`,
                structure: billStructure,
                type: "bill",
                unidades: unidadesBill,
              });
            }

            // 2. TRABAJO UPLOAD NOTES: Si weUploadToSystem es true
            if (weUploadToSystem && unidadesUploadNotes > 0) {
              const uploadNotesStructure = {
                upload_notes: {
                  units: unidadesUploadNotes,
                  worker: "",
                  state: "unpaid",
                },
              };
              doitWorkUpdates.push({
                path: `${yearPath}.${monthPath}.doit_work.${documentName}.upload_notes`,
                structure: uploadNotesStructure,
                type: "upload_notes",
                unidades: unidadesUploadNotes,
              });
            }

            // 3. TRABAJO NOTES - SIEMPRE se crea si hay subclientes (INDEPENDIENTEMENTE de weDoTheBill)
            if (clients && Array.isArray(clients) && clients.length > 0) {
              const notesStructure = {};

              clients.forEach((clientUnit) => {
                if (clientUnit.name && clientUnit.units) {
                  // ✅ FORMATEAR NOMBRES DE SUBCLIENTES PARA BACKEND
                  const clientUnitNameForBackend = formatNameForBackend(
                    clientUnit.name
                  );
                  notesStructure[clientUnitNameForBackend] = {
                    units: clientUnit.units,
                    worker: "",
                    state: "unpaid",
                  };
                }
              });

              if (Object.keys(notesStructure).length > 0) {
                doitWorkUpdates.push({
                  path: `${yearPath}.${monthPath}.doit_work.${documentName}.notes`,
                  structure: notesStructure,
                  type: "notes",
                  unidades: "variables por subcliente",
                });
              }
            }

            // ✅ EJECUTAR ACTUALIZACIONES DE DOIT_WORK CON $set ANIDADOS
            for (const update of doitWorkUpdates) {
              try {
                const doitWorkUpdate = await clientsCollection.updateOne(
                  { _id: new ObjectId(selectedClient) },
                  {
                    $set: {
                      [update.path]: update.structure,
                      updated_at: new Date(),
                    },
                  }
                );

                if (doitWorkUpdate.modifiedCount > 0) {
                  if (update.type === "notes") {
                    messages.push(
                      `✅ Trabajo ${
                        update.type
                      } creado en doit_work para "${formatNameForDisplay(
                        documentName
                      )}" con ${
                        Object.keys(update.structure).length
                      } subclientes`
                    );
                  } else {
                    messages.push(
                      `✅ Trabajo ${
                        update.type
                      } creado en doit_work para "${formatNameForDisplay(
                        documentName
                      )}" con ${update.unidades} unidades`
                    );
                  }
                }
              } catch (doitWorkError) {
                messages.push(
                  `❌ Error al crear trabajo ${
                    update.type
                  } en doit_work para "${formatNameForDisplay(
                    documentName
                  )}": ${doitWorkError.message}`
                );
              }
            }
          } catch (clientUpdateError) {
            messages.push(
              `❌ Error al actualizar el cliente: ${clientUpdateError.message}`
            );
          }
        } else {
          documentsWithErrors.push(documentName);
          messages.push(
            `❌ Error al agregar el documento "${formatNameForDisplay(
              documentName
            )}"`
          );
        }
      } catch (dbError) {
        documentsWithErrors.push(documentName);
        messages.push(
          `❌ Error de base de datos al agregar "${formatNameForDisplay(
            documentName
          )}": ${dbError.message}`
        );
      }
    }

    // ✅ PASO FINAL: EJECUTAR calculateWorkPayments SI SE PROCESARON DOCUMENTOS
    let calculationResult = null;
    let calculationError = null;

    if (documentsProcessed.length > 0) {
      try {
        const clientId = selectedClient;

        await clientsCollection.updateOne(
          { _id: new ObjectId(clientId) },
          {
            $set: {
              need_recalculate: true,
              updated_at: new Date(),
            },
          }
        );

        calculationResult = await calculateWorkPayments(clientId);
        messages.push("✅ Cálculo automático de pagos ejecutado exitosamente");
      } catch (calcError) {
        calculationError = calcError.message;
        messages.push(
          `❌ Error en cálculo automático de pagos: ${calcError.message}`
        );
      }
    }

    const totalProcessed =
      documentsProcessed.length +
      documentsSkipped.length +
      documentsWithErrors.length;

    const response = {
      success: documentsWithErrors.length === 0,
      message:
        documentsProcessed.length > 0
          ? "✅ Procesamiento completado exitosamente"
          : "❌ No se agregaron nuevos documentos (algunos ya existían)",
      data: {
        documentsProcessed: documentsProcessed.length,
        documentsSkipped: documentsSkipped.length,
        documentsWithErrors: documentsWithErrors.length,
        totalDocuments: totalProcessed,
        insertedDocumentIds: insertedDocumentIds,
        details: messages,
      },
    };

    if (calculationResult) {
      response.calculationResult = calculationResult;
    }

    if (calculationError) {
      response.calculationError = calculationError;
      if (documentsProcessed.length > 0) {
        response.message =
          "⚠️ Documentos procesados pero con errores en el cálculo automático";
      }
    }

    if (documentsWithErrors.length === 0) {
      return res.status(200).json(response);
    } else {
      return res.status(207).json(response);
    }
  } catch (error) {
    console.error("Error en uploadDocuments:", error);
    return res.status(500).json({
      success: false,
      message: "❌ Error interno del servidor",
      error: error.message,
    });
  }
}
