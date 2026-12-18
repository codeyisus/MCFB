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

// Funciones de cálculo de unidades (las mismas que en uploadDocuments)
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

function calcularUnidadesUploadNotes(clients) {
  if (!clients || !Array.isArray(clients)) return 0;

  const cantidadSubclientes = clients.length;

  if (cantidadSubclientes === 0) return 0;
  if (cantidadSubclientes <= 5) return 10;
  return 20; // 6 o más subclientes
}

export async function updateDocument(req, res) {
  try {
    const { documentId, weDoTheBill, uploadToSystem } = req.body.docData;

    if (!documentId) {
      return res.status(400).json({
        success: false,
        message: "Se requiere el ID del documento",
      });
    }

    const hasValidWeDoTheBill =
      weDoTheBill !== undefined && weDoTheBill !== null;
    const hasValidUploadToSystem =
      uploadToSystem !== undefined && uploadToSystem !== null;

    if (!hasValidWeDoTheBill && !hasValidUploadToSystem) {
      return res.status(400).json({
        success: false,
        message:
          "Se requiere al menos un campo válido para actualizar (weDoTheBill o uploadToSystem)",
      });
    }

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");
    const clientsCollection = database.collection("Clients");

    // Obtener el documento actual para tener los datos necesarios
    const existingDocument = await documentationCollection.findOne({
      _id: new ObjectId(documentId),
    });

    if (!existingDocument) {
      return res.status(404).json({
        success: false,
        message: "Documento no encontrado",
      });
    }

    // ✅ OBTENER NOMBRES FORMATEADOS PARA MENSAJES
    const documentNameDisplay = formatNameForDisplay(existingDocument.name);
    const clientNameDisplay = formatNameForDisplay(existingDocument.client);

    // ✅ VERIFICAR SI REALMENTE HAY CAMBIOS
    const currentWeDoTheBill = existingDocument.we_do_the_bill;
    const currentUploadToSystem = existingDocument.upload_to_system;

    // Determinar si realmente hay cambios que justifiquen una actualización
    const weDoTheBillChanged =
      hasValidWeDoTheBill && currentWeDoTheBill !== Boolean(weDoTheBill);
    const uploadToSystemChanged =
      hasValidUploadToSystem &&
      currentUploadToSystem !== Boolean(uploadToSystem);

    if (!weDoTheBillChanged && !uploadToSystemChanged) {
      return res.status(200).json({
        success: true,
        message:
          "No hubo cambios en el documento (los valores ya estaban actualizados)",
        data: {
          document: {
            ...existingDocument,
            name: documentNameDisplay, // ✅ Formatear para respuesta
            client: clientNameDisplay, // ✅ Formatear para respuesta
          },
          details: [
            "No se realizaron cambios - los valores ya estaban actualizados",
          ],
        },
      });
    }

    const updateFields = {};

    if (weDoTheBillChanged) {
      updateFields.we_do_the_bill = Boolean(weDoTheBill);
    }

    if (uploadToSystemChanged) {
      updateFields.upload_to_system = Boolean(uploadToSystem);
    }

    updateFields.updated_at = new Date();

    // Actualizar Documentation solo si hay cambios reales
    const result = await documentationCollection.updateOne(
      { _id: new ObjectId(documentId) },
      { $set: updateFields }
    );

    // Obtener el documento actualizado
    const updatedDocument = await documentationCollection.findOne({
      _id: new ObjectId(documentId),
    });

    // ✅ NUEVA FUNCIONALIDAD: Actualizar trabajos en Clients SOLO si hay cambios
    const messages = [];
    let clientIdForCalculation = null;

    try {
      // ✅ MODIFICACIÓN: Buscar el cliente por nombre (usando nombre formateado para backend)
      const clientNameForSearch = existingDocument.client; // Ya viene formateado de la BD
      const clientDoc = await clientsCollection.findOne({
        name: clientNameForSearch,
      });

      if (!clientDoc) {
        messages.push("⚠️ Cliente no encontrado en la colección Clients");
      } else {
        clientIdForCalculation = clientDoc._id; // Guardar el ID para el cálculo posterior

        const yearPath = `year_${existingDocument.year}`;
        const monthPath = `month_${existingDocument.month.padStart(2, "0")}`;
        const documentName = existingDocument.name; // ✅ Ya viene formateado de la BD

        // Convertir notes object a array para calcular unidades
        const clientsArray = existingDocument.notes
          ? Object.keys(existingDocument.notes).map((name) => ({
              name,
              units: existingDocument.notes[name],
            }))
          : [];

        // Calcular unidades según la lógica
        const unidadesBill = calcularUnidadesPorSubclientes(clientsArray);
        const unidadesUploadNotes = calcularUnidadesUploadNotes(clientsArray);

        // ✅ MODIFICACIÓN: LAS NOTAS SIEMPRE SE CREAN/MANTIENEN (INDEPENDIENTEMENTE DE weDoTheBill)
        // Crear/actualizar trabajos notes para cada subcliente SIEMPRE que existan subclientes
        if (
          existingDocument.notes &&
          typeof existingDocument.notes === "object" &&
          Object.keys(existingDocument.notes).length > 0
        ) {
          const notesPath = `${yearPath}.${monthPath}.doit_work.${documentName}.notes`;
          let notesCreated = 0;
          let notesUpdated = 0;

          for (const [subclientName, units] of Object.entries(
            existingDocument.notes
          )) {
            // ✅ LOS NOMBRES DE SUBCLIENTES YA VIENEN FORMATEADOS DE LA BD
            const specificNotePath = `${notesPath}.${subclientName}`;

            // Verificar si el trabajo note ya existe
            const existingNote =
              clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName]
                ?.notes?.[subclientName];

            if (existingNote) {
              // ✅ ACTUALIZAR unidades del note existente si cambiaron
              if (existingNote.units !== units) {
                const updateResult = await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [`${specificNotePath}.units`]: units,
                      updated_at: new Date(),
                    },
                  }
                );

                if (updateResult.modifiedCount > 0) {
                  messages.push(
                    `✅ Trabajo notes."${formatNameForDisplay(
                      subclientName
                    )}" actualizado: ${existingNote.units} → ${units} unidades`
                  );
                  notesUpdated++;
                }
              } else {
                messages.push(
                  `ℹ️ Trabajo notes."${formatNameForDisplay(
                    subclientName
                  )}" ya existe con ${units} unidades`
                );
              }
            } else {
              // ✅ CREAR nuevo trabajo note
              const noteStructure = {
                units: units,
                worker: "",
                state: "unpaid",
              };

              const updateResult = await clientsCollection.updateOne(
                { _id: clientDoc._id },
                {
                  $set: {
                    [specificNotePath]: noteStructure,
                    updated_at: new Date(),
                  },
                }
              );

              if (updateResult.modifiedCount > 0) {
                messages.push(
                  `✅ Trabajo notes."${formatNameForDisplay(
                    subclientName
                  )}" creado con ${units} unidades`
                );
                notesCreated++;
              } else {
                // Si falla, intentar crear la estructura paso a paso
                await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [yearPath]: clientDoc[yearPath] || {},
                      [`${yearPath}.${monthPath}`]:
                        clientDoc[yearPath]?.[monthPath] || {},
                      [`${yearPath}.${monthPath}.doit_work`]:
                        clientDoc[yearPath]?.[monthPath]?.doit_work || {},
                      [`${yearPath}.${monthPath}.doit_work.${documentName}`]:
                        clientDoc[yearPath]?.[monthPath]?.doit_work?.[
                          documentName
                        ] || {},
                      [`${yearPath}.${monthPath}.doit_work.${documentName}.notes`]:
                        clientDoc[yearPath]?.[monthPath]?.doit_work?.[
                          documentName
                        ]?.notes || {},
                      [specificNotePath]: noteStructure,
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Trabajo notes."${formatNameForDisplay(
                    subclientName
                  )}" creado con ${units} unidades (con creación paso a paso)`
                );
                notesCreated++;
              }
            }
          }

          if (notesCreated > 0 || notesUpdated > 0) {
            messages.push(
              `✅ Notas actualizadas: ${notesCreated} creadas, ${notesUpdated} actualizadas`
            );
          }
        } else {
          messages.push(
            "ℹ️ No hay subclientes en notes para crear/actualizar trabajos"
          );
        }

        // ✅ MANEJAR TRABAJO BILL - SOLO SI CAMBIÓ weDoTheBill
        if (weDoTheBillChanged) {
          const billPath = `${yearPath}.${monthPath}.doit_work.${documentName}.bill`;

          if (weDoTheBill) {
            // ✅ CREAR TRABAJO BILL
            const existingBill =
              clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName]?.bill;

            if (existingBill) {
              // Actualizar unidades si cambiaron
              if (
                existingBill.bill &&
                existingBill.bill.units !== unidadesBill
              ) {
                await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [`${billPath}.bill.units`]: unidadesBill,
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Trabajo bill actualizado: ${existingBill.bill.units} → ${unidadesBill} unidades`
                );
              } else {
                messages.push(
                  `ℹ️ El trabajo bill ya existe con ${unidadesBill} unidades`
                );
              }
            } else {
              // ✅ ESTRUCTURA CORRECTA: bill.bill
              const billStructure = {
                bill: {
                  units: unidadesBill,
                  worker: "",
                  state: "unpaid",
                },
              };

              const updateResult = await clientsCollection.updateOne(
                { _id: clientDoc._id },
                {
                  $set: {
                    [billPath]: billStructure,
                    updated_at: new Date(),
                  },
                }
              );

              if (updateResult.modifiedCount > 0) {
                messages.push(
                  `✅ Trabajo bill creado en doit_work con ${unidadesBill} unidades`
                );
              } else {
                // Si falla, intentar crear la estructura paso a paso
                await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [yearPath]: clientDoc[yearPath] || {},
                      [`${yearPath}.${monthPath}`]:
                        clientDoc[yearPath]?.[monthPath] || {},
                      [`${yearPath}.${monthPath}.doit_work`]:
                        clientDoc[yearPath]?.[monthPath]?.doit_work || {},
                      [`${yearPath}.${monthPath}.doit_work.${documentName}`]:
                        {},
                      [billPath]: billStructure,
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Trabajo bill creado en doit_work con ${unidadesBill} unidades (con creación paso a paso)`
                );
              }
            }
          } else {
            // ✅ ELIMINAR SOLO trabajo bill (las notas se mantienen)
            const billExists =
              clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName]?.bill;

            if (billExists) {
              console.log("🔍 Estructura de bill encontrada:", billExists);
              const billData = billExists.bill;

              if (
                billData &&
                (!billData.worker || billData.worker.trim() === "")
              ) {
                // ✅ ELIMINAR bill porque tiene worker vacío
                const updateResult = await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $unset: {
                      [billPath]: "",
                    },
                    $set: {
                      updated_at: new Date(),
                    },
                  }
                );

                if (updateResult.modifiedCount > 0) {
                  messages.push("✅ Trabajo bill eliminado (worker vacío)");
                } else {
                  messages.push("❌ El trabajo bill no se pudo eliminar");
                }
              } else if (
                billData &&
                billData.worker &&
                billData.worker.trim() !== ""
              ) {
                messages.push(
                  `ℹ️ Trabajo bill mantiene su worker asignado: "${formatNameForDisplay(
                    billData.worker
                  )}"`
                );
              }
            } else {
              messages.push(
                "ℹ️ El trabajo bill no existía, no se requiere eliminación"
              );
            }
          }
        }

        // ✅ MANEJAR TRABAJO UPLOAD NOTES - SOLO SI CAMBIÓ uploadToSystem
        if (uploadToSystemChanged) {
          const uploadNotesPath = `${yearPath}.${monthPath}.doit_work.${documentName}.upload_notes`;

          if (uploadToSystem) {
            // ✅ VERIFICAR SI EL TRABAJO YA EXISTE ANTES DE CREARLO
            const existingUploadNotes =
              clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName]
                ?.upload_notes;

            if (existingUploadNotes) {
              // Actualizar unidades si cambiaron
              if (
                existingUploadNotes.upload_notes &&
                existingUploadNotes.upload_notes.units !== unidadesUploadNotes
              ) {
                await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [`${uploadNotesPath}.upload_notes.units`]:
                        unidadesUploadNotes,
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Trabajo upload_notes actualizado: ${existingUploadNotes.upload_notes.units} → ${unidadesUploadNotes} unidades`
                );
              } else {
                messages.push(
                  `ℹ️ El trabajo upload_notes ya existe con ${unidadesUploadNotes} unidades`
                );
              }
            } else {
              // ✅ ESTRUCTURA CORRECTA: upload_notes.upload_notes
              const uploadNotesStructure = {
                upload_notes: {
                  units: unidadesUploadNotes,
                  worker: "",
                  state: "unpaid",
                },
              };

              const updateResult = await clientsCollection.updateOne(
                { _id: clientDoc._id },
                {
                  $set: {
                    [uploadNotesPath]: uploadNotesStructure,
                    updated_at: new Date(),
                  },
                }
              );

              if (updateResult.modifiedCount > 0) {
                messages.push(
                  `✅ Trabajo upload_notes creado en doit_work con ${unidadesUploadNotes} unidades`
                );
              } else {
                // Si falla, intentar crear la estructura paso a paso
                await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $set: {
                      [yearPath]: clientDoc[yearPath] || {},
                      [`${yearPath}.${monthPath}`]:
                        clientDoc[yearPath]?.[monthPath] || {},
                      [`${yearPath}.${monthPath}.doit_work`]:
                        clientDoc[yearPath]?.[monthPath]?.doit_work || {},
                      [`${yearPath}.${monthPath}.doit_work.${documentName}`]:
                        {},
                      [uploadNotesPath]: uploadNotesStructure,
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `✅ Trabajo upload_notes creado en doit_work con ${unidadesUploadNotes} unidades (con creación paso a paso)`
                );
              }
            }
          } else {
            // Eliminar trabajo upload_notes
            const uploadNotesExists =
              clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName]
                ?.upload_notes;

            if (uploadNotesExists) {
              console.log(
                "🔍 Estructura de upload_notes encontrada:",
                uploadNotesExists
              );

              const uploadNotesData = uploadNotesExists.upload_notes;

              if (
                uploadNotesData &&
                (!uploadNotesData.worker ||
                  uploadNotesData.worker.trim() === "")
              ) {
                // ✅ ELIMINAR upload_notes porque tiene worker vacío
                const updateResult = await clientsCollection.updateOne(
                  { _id: clientDoc._id },
                  {
                    $unset: {
                      [uploadNotesPath]: "",
                    },
                    $set: {
                      updated_at: new Date(),
                    },
                  }
                );

                if (updateResult.modifiedCount > 0) {
                  messages.push(
                    "✅ Trabajo upload_notes eliminado de doit_work"
                  );
                } else {
                  messages.push(
                    "❌ El trabajo upload_notes no se pudo eliminar"
                  );
                }
              } else if (
                uploadNotesData &&
                uploadNotesData.worker &&
                uploadNotesData.worker.trim() !== ""
              ) {
                messages.push(
                  `ℹ️ Trabajo upload_notes mantiene su worker asignado: "${formatNameForDisplay(
                    uploadNotesData.worker
                  )}"`
                );
              }
            } else {
              messages.push(
                "ℹ️ El trabajo upload_notes no existía, no se requiere eliminación"
              );
            }
          }
        }
      }

      // ✅ PASO FINAL: EJECUTAR calculateWorkPayments SI SE ACTUALIZÓ EL CLIENTE
      let calculationResult = null;
      let calculationError = null;

      if (
        clientIdForCalculation &&
        (weDoTheBillChanged || uploadToSystemChanged)
      ) {
        console.log("🔍 PASO FINAL: Ejecutando calculateWorkPayments...");
        try {
          const clientId = clientIdForCalculation;

          await clientsCollection.updateOne(
            { _id: new ObjectId(clientId) },
            {
              $set: {
                need_recalculate: true,
                updated_at: new Date(),
              },
            }
          );

          calculationResult = await calculateWorkPayments(clientId.toString());
          messages.push("Cálculo automático de pagos ejecutado exitosamente");
        } catch (calcError) {
          calculationError = calcError.message;
          console.error("❌ Error en calculateWorkPayments:", calcError);
          messages.push(
            `Error en cálculo automático de pagos: ${calcError.message}`
          );
        }
      } else {
        console.log(
          "ℹ️ No se realizaron cambios en trabajos, omitiendo calculateWorkPayments"
        );
      }
    } catch (clientsError) {
      messages.push(
        `⚠️ Error al actualizar trabajos en Clients: ${clientsError.message}`
      );
    }

    const responseDetails = [];
    if (weDoTheBillChanged)
      responseDetails.push(`we_do_the_bill actualizado a: ${weDoTheBill}`);
    if (uploadToSystemChanged)
      responseDetails.push(`upload_to_system actualizado a: ${uploadToSystem}`);

    // Combinar todos los mensajes
    const allDetails = [...responseDetails, ...messages];

    return res.status(200).json({
      success: true,
      message: "Documento actualizado exitosamente",
      data: {
        document: {
          ...updatedDocument,
          name: documentNameDisplay, // ✅ Formatear para respuesta
          client: clientNameDisplay, // ✅ Formatear para respuesta
        },
        details: allDetails,
      },
    });
  } catch (error) {
    console.error("Error en updateDocument:", error);

    if (
      error.message.includes("Invalid ObjectId") ||
      error.message.includes("BSONError")
    ) {
      return res.status(400).json({
        success: false,
        message: "ID de documento inválido",
        error: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
}
