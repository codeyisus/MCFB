import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { deleteDocumentInClientResume } from "./deleteDocumentInClientResume.js";
import { calculateWorkPayments } from "./calculateWorkPayments.js";

export async function deleteDocument(req, res) {
  try {
    const { documentId, documentName, month, year } = req.body.docData;

    if (!documentId || !documentName || !month || !year) {
      return res.status(400).json({
        success: false,
        message:
          "Datos incompletos. Se requieren documentId, documentName, month y year",
      });
    }

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");
    const clientsCollection = database.collection("Clients");
    const idListCollection = database.collection("ID_List");

    const messages = [];
    let deletionSuccessful = false;
    let actualDocumentId = documentId;
    let clientName = null;
    let clientIdForCalculation = null;

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;

    const idListFilter = { collection_name: "Documentation" };
    const idListDoc = await idListCollection.findOne(idListFilter);

    // ✅ PRIMERO: Obtener información del documento para saber a qué cliente pertenece
    let documentToDelete = null;
    if (actualDocumentId) {
      documentToDelete = await documentationCollection.findOne({
        _id: new ObjectId(actualDocumentId),
      });
    }

    if (
      !documentToDelete &&
      idListDoc &&
      idListDoc.ids?.[yearField]?.[monthField]?.[documentName]
    ) {
      actualDocumentId = idListDoc.ids[yearField][monthField][documentName];
      documentToDelete = await documentationCollection.findOne({
        _id: new ObjectId(actualDocumentId),
      });
    }

    if (!documentToDelete) {
      return res.status(404).json({
        success: false,
        message: "Documento no encontrado",
      });
    }

    clientName = documentToDelete.client;
    messages.push(`Documento pertenece al cliente: ${clientName}`);

    try {
      const yearPath = `year_${year}`;
      const monthPath = `month_${month.padStart(2, "0")}`;
      const documentWorkPath = `${yearPath}.${monthPath}.doit_work.${documentName}`;

      // Buscar el cliente
      const clientDoc = await clientsCollection.findOne({ name: clientName });

      if (clientDoc) {
        clientIdForCalculation = clientDoc._id;

        // Verificar si existe la estructura del documento en doit_work
        const documentWork =
          clientDoc[yearPath]?.[monthPath]?.doit_work?.[documentName];

        if (documentWork) {
          // ✅ MODIFICACIÓN: Verificar trabajos que IMPIDEN eliminación (SOLO SI TIENEN DATOS REALES)
          const blockingWorkTypes = [];

          // ✅ VERIFICAR BILL - Solo si tiene datos reales
          if (documentWork.bill && hasRealData(documentWork.bill)) {
            blockingWorkTypes.push("bill");
          }

          // ✅ VERIFICAR UPLOAD_NOTES - Solo si tiene datos reales
          if (
            documentWork.upload_notes &&
            hasRealData(documentWork.upload_notes)
          ) {
            blockingWorkTypes.push("upload_notes");
          }

          // ✅ VERIFICAR OPEN - Solo si tiene datos reales
          if (documentWork.open && hasRealData(documentWork.open)) {
            blockingWorkTypes.push("open");
          }

          // ✅ VERIFICAR SPR - Solo si tiene datos reales
          if (documentWork.spr && hasRealData(documentWork.spr)) {
            blockingWorkTypes.push("spr");
          }

          // ✅ NUEVA VERIFICACIÓN: Revisar si en las NOTES hay algún trabajador asignado
          let notesWithWorkers = [];
          if (documentWork.notes && typeof documentWork.notes === "object") {
            for (const [subclientName, noteData] of Object.entries(
              documentWork.notes
            )) {
              // ✅ MODIFICACIÓN: Verificar que noteData tenga datos reales
              if (
                noteData &&
                hasRealData(noteData) &&
                noteData.worker &&
                noteData.worker.trim() !== ""
              ) {
                notesWithWorkers.push({
                  subclient: subclientName,
                  worker: noteData.worker,
                });
              }
            }
          }

          // Si hay trabajos BLOQUEANTES CON DATOS REALES O notes con trabajadores, impedir la eliminación
          if (blockingWorkTypes.length > 0 || notesWithWorkers.length > 0) {
            let errorMessage =
              "No se puede eliminar el documento porque tiene: ";

            const errorParts = [];

            // Agregar trabajos bloqueantes al mensaje
            if (blockingWorkTypes.length > 0) {
              const workMessages = [];
              if (blockingWorkTypes.includes("bill")) workMessages.push("Bill");
              if (blockingWorkTypes.includes("upload_notes"))
                workMessages.push("Subido al Sistema");
              if (blockingWorkTypes.includes("open")) workMessages.push("Open");
              if (blockingWorkTypes.includes("spr")) workMessages.push("Spr");

              errorParts.push(
                `trabajos asociados (${workMessages.join(", ")})`
              );
            }

            // Agregar notes con trabajadores al mensaje
            if (notesWithWorkers.length > 0) {
              const workerMessages = notesWithWorkers.map(
                (note) => `${note.subclient} (${note.worker})`
              );
              errorParts.push(
                `notas con trabajadores asignados: ${workerMessages.join(", ")}`
              );
            }

            errorMessage += errorParts.join(" y ");

            return res.status(400).json({
              success: false,
              message: errorMessage,
              data: {
                hasWork: true,
                blockingWorkTypes: blockingWorkTypes,
                hasNotesWithWorkers: notesWithWorkers.length > 0,
                notesWithWorkers: notesWithWorkers,
                totalNotes: documentWork.notes
                  ? Object.keys(documentWork.notes).length
                  : 0,
                clientName: clientName,
                documentName: documentName,
              },
            });
          } else {
            // ✅ NO HAY TRABAJOS BLOQUEANTES CON DATOS REALES NI NOTES CON TRABAJADORES - PERMITIR ELIMINACIÓN
            if (documentWork.notes) {
              const notesCount = Object.keys(documentWork.notes).length;
              const notesWithData = countNotesWithRealData(documentWork.notes);

              messages.push(
                `✅ Documento tiene ${notesCount} trabajo(s) de notas, ${notesWithData} con datos reales - PERMITIDO eliminar`
              );
            }

            // ✅ VERIFICAR SI HAY ESTRUCTURAS VACÍAS
            const emptyStructures = checkEmptyStructures(documentWork);
            if (emptyStructures.length > 0) {
              messages.push(
                `Se encontraron estructuras vacías: ${emptyStructures.join(
                  ", "
                )} - PERMITIDO eliminar`
              );
            }

            messages.push(
              "No se encontraron trabajos bloqueantes con datos reales, procediendo con eliminación"
            );
          }
        } else {
          messages.push(
            "No se encontró estructura de trabajos para este documento, procediendo con eliminación"
          );
        }
      } else {
        messages.push(
          "Cliente no encontrado en Clients, procediendo con eliminación del documento"
        );
      }
    } catch (workCheckError) {
      messages.push(
        `Advertencia: Error al verificar trabajos: ${workCheckError.message}. Procediendo con eliminación`
      );
    }

    // ✅ CONTINUAR CON EL PROCESO DE ELIMINACIÓN ORIGINAL
    if (idListDoc && idListDoc.ids?.[yearField]?.[monthField]?.[documentName]) {
      actualDocumentId = idListDoc.ids[yearField][monthField][documentName];

      const updateResult = await idListCollection.updateOne(idListFilter, {
        $unset: {
          [`ids.${yearField}.${monthField}.${documentName}`]: "",
        },
      });

      if (updateResult.modifiedCount > 0) {
        messages.push(`Documento "${documentName}" eliminado de ID_List`);

        // ✅ VERIFICACIÓN MEJORADA: Limpiar estructuras vacías en ID_List
        const currentIdList = await idListCollection.findOne(idListFilter);

        // Verificar si el mes queda vacío
        if (
          currentIdList?.ids?.[yearField]?.[monthField] &&
          Object.keys(currentIdList.ids[yearField][monthField]).length === 0
        ) {
          await idListCollection.updateOne(idListFilter, {
            $unset: {
              [`ids.${yearField}.${monthField}`]: "",
            },
          });
          messages.push(
            `Mes ${monthField} eliminado de ID_List por estar vacío`
          );

          // Verificar si el año queda vacío
          if (
            currentIdList?.ids?.[yearField] &&
            Object.keys(currentIdList.ids[yearField]).length === 0
          ) {
            await idListCollection.updateOne(idListFilter, {
              $unset: {
                [`ids.${yearField}`]: "",
              },
            });
            messages.push(
              `Año ${yearField} eliminado de ID_List por estar vacío`
            );
          }
        }
      } else {
        messages.push(`Advertencia: No se pudo eliminar de ID_List`);
      }
    } else {
      messages.push(
        `Advertencia: Documento no encontrado en ID_List, procediendo con ID proporcionado`
      );
    }

    let deleteResult;

    if (actualDocumentId) {
      deleteResult = await documentationCollection.deleteOne({
        _id: new ObjectId(actualDocumentId),
      });
    } else if (documentId) {
      deleteResult = await documentationCollection.deleteOne({
        _id: new ObjectId(documentId),
      });
    }

    if (deleteResult && deleteResult.deletedCount > 0) {
      deletionSuccessful = true;
      messages.push(
        `Documento "${documentName}" eliminado de la colección Documentation`
      );

      // ✅ ACTUALIZAR LA COLECCIÓN CLIENTS: Eliminar el documento COMPLETAMENTE
      if (clientName) {
        try {
          const yearPath = `year_${year}`;
          const monthPath = `month_${month.padStart(2, "0")}`;
          const documentsPath = `${yearPath}.${monthPath}.documents`;
          const doitWorkPath = `${yearPath}.${monthPath}.doit_work.${documentName}`;

          // Buscar el cliente por nombre
          const client = await clientsCollection.findOne({ name: clientName });

          if (client) {
            // 1. Eliminar el ObjectId del documento del array usando $pull
            const updateClientResult = await clientsCollection.updateOne(
              { name: clientName },
              {
                $pull: {
                  [documentsPath]: new ObjectId(actualDocumentId || documentId),
                },
                $set: {
                  updated_at: new Date(),
                },
              }
            );

            if (updateClientResult.modifiedCount > 0) {
              messages.push(
                `ObjectId del documento eliminado del cliente "${clientName}" en la colección Clients`
              );
            } else {
              messages.push(
                `Advertencia: No se pudo eliminar el ObjectId del documento del cliente "${clientName}" en Clients (posiblemente no existía en el array)`
              );
            }

            // 2. ✅ NUEVO: ELIMINAR EL NOMBRE DEL DOCUMENTO DEL ARRAY documents
            const documentsArrayPath = `${yearPath}.${monthPath}.documents`;
            const currentClientAfterIdRemoval = await clientsCollection.findOne(
              { name: clientName }
            );

            if (
              currentClientAfterIdRemoval &&
              currentClientAfterIdRemoval[yearPath]?.[monthPath]?.documents
            ) {
              const currentDocuments =
                currentClientAfterIdRemoval[yearPath][monthPath].documents;

              // Verificar si el nombre del documento está en el array
              const documentNameIndex = currentDocuments.indexOf(documentName);

              if (documentNameIndex > -1) {
                const updateNameResult = await clientsCollection.updateOne(
                  { name: clientName },
                  {
                    $pull: {
                      [documentsArrayPath]: documentName,
                    },
                    $set: {
                      updated_at: new Date(),
                    },
                  }
                );

                if (updateNameResult.modifiedCount > 0) {
                  messages.push(
                    `✅ Nombre del documento "${documentName}" eliminado del array documents del cliente`
                  );
                } else {
                  messages.push(
                    `⚠️ No se pudo eliminar el nombre del documento del array documents`
                  );
                }
              } else {
                messages.push(
                  `ℹ️ El nombre del documento no estaba en el array documents`
                );
              }
            }

            // 3. ✅ ELIMINAR ENTRADA COMPLETA EN DOIT_WORK (INCLUYENDO NOTES)
            // Verificar si existe una entrada en doit_work para este documento
            if (
              client[yearPath]?.[monthPath]?.doit_work?.[documentName] !==
              undefined
            ) {
              // ✅ MODIFICACIÓN: Eliminar TODA la entrada del documento en doit_work (incluyendo notes)
              const deleteDoitWorkResult = await clientsCollection.updateOne(
                { name: clientName },
                {
                  $unset: {
                    [doitWorkPath]: "",
                  },
                  $set: {
                    updated_at: new Date(),
                  },
                }
              );

              if (deleteDoitWorkResult.modifiedCount > 0) {
                messages.push(
                  `✅ Entrada completa en doit_work eliminada para el documento "${documentName}" (incluyendo notas)`
                );
              } else {
                messages.push(
                  `Advertencia: No se pudo eliminar la entrada en doit_work para "${documentName}"`
                );
              }

              // ✅ VERIFICAR SI DOIT_WORK QUEDA VACÍO Y ELIMINARLO
              const updatedClientAfterDoitWork =
                await clientsCollection.findOne({ name: clientName });
              const currentDoitWork =
                updatedClientAfterDoitWork?.[yearPath]?.[monthPath]?.doit_work;

              if (
                currentDoitWork &&
                Object.keys(currentDoitWork).length === 0
              ) {
                // Eliminar doit_work por estar vacío
                await clientsCollection.updateOne(
                  { name: clientName },
                  {
                    $unset: {
                      [`${yearPath}.${monthPath}.doit_work`]: "",
                    },
                    $set: {
                      updated_at: new Date(),
                    },
                  }
                );
                messages.push(
                  `doit_work eliminado por estar vacío en el mes ${monthPath}`
                );
              }
            } else {
              messages.push(
                `No se encontró entrada en doit_work para el documento "${documentName}"`
              );
            }

            // 4. ✅ VERIFICACIÓN COMPLETA: Limpiar estructuras vacías en Clients
            const updatedClient = await clientsCollection.findOne({
              name: clientName,
            });

            if (updatedClient && updatedClient[yearPath]) {
              // Verificar si el mes queda completamente vacío
              const monthData = updatedClient[yearPath][monthPath];
              if (monthData) {
                const documentsEmpty =
                  !monthData.documents ||
                  (Array.isArray(monthData.documents) &&
                    monthData.documents.length === 0);
                const paymentsEmpty =
                  !monthData.payments ||
                  (Array.isArray(monthData.payments) &&
                    monthData.payments.length === 0);
                const collectionsEmpty =
                  !monthData.collections ||
                  (Array.isArray(monthData.collections) &&
                    monthData.collections.length === 0);
                const doitWorkEmpty =
                  !monthData.doit_work ||
                  Object.keys(monthData.doit_work || {}).length === 0;

                // ✅ NUEVA VERIFICACIÓN: Revisar si hay bonus con units distinto de 0
                const hasBonusWithUnits = checkBonusWithUnits(monthData);

                // Si todas las secciones del mes están vacías Y no hay bonus con units, eliminar el mes completo
                if (
                  documentsEmpty &&
                  paymentsEmpty &&
                  collectionsEmpty &&
                  doitWorkEmpty &&
                  !hasBonusWithUnits // ✅ SOLO eliminar si no hay bonus con units
                ) {
                  await clientsCollection.updateOne(
                    { name: clientName },
                    {
                      $unset: {
                        [`${yearPath}.${monthPath}`]: "",
                      },
                      $set: {
                        updated_at: new Date(),
                      },
                    }
                  );
                  messages.push(
                    `Mes ${monthPath} eliminado del cliente por estar completamente vacío`
                  );

                  // Verificar si el año queda vacío después de eliminar el mes
                  const yearData = updatedClient[yearPath];
                  const yearEmpty =
                    yearData &&
                    Object.keys(yearData).filter((key) => key !== monthPath)
                      .length === 0;

                  if (yearEmpty) {
                    await clientsCollection.updateOne(
                      { name: clientName },
                      {
                        $unset: {
                          [yearPath]: "",
                        },
                        $set: {
                          updated_at: new Date(),
                        },
                      }
                    );
                    messages.push(
                      `Año ${yearPath} eliminado del cliente por estar vacío`
                    );
                  }
                } else if (hasBonusWithUnits) {
                  // ✅ NUEVO: Informar que el mes se mantiene por tener bonus con units
                  messages.push(
                    `ℹ️ El mes ${monthPath} se mantiene porque tiene un bonus con units distinto de 0`
                  );
                }
              }
            }
          } else {
            messages.push(
              `Advertencia: Cliente "${clientName}" no encontrado en la colección Clients`
            );
          }

          // ✅ ELIMINAR DEL RESUMEN DEL CLIENTE
          try {
            await deleteDocumentInClientResume(
              clientName,
              documentName,
              month,
              year
            );
            messages.push(`Documento eliminado del resumen del cliente`);
          } catch (resumeError) {
            messages.push(
              `Advertencia: No se pudo eliminar el documento del resumen: ${resumeError.message}`
            );
          }

          // ✅ EJECUTAR calculateWorkPayments SI SE ELIMINÓ ALGO DE DOIT_WORK
          let calculationResult = null;
          let calculationError = null;

          if (clientIdForCalculation) {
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

              calculationResult = await calculateWorkPayments(
                clientId.toString()
              );
              messages.push(
                "Cálculo automático de pagos ejecutado exitosamente"
              );
            } catch (calcError) {
              calculationError = calcError.message;
              messages.push(
                `Error en cálculo automático de pagos: ${calcError.message}`
              );
            }
          }
        } catch (clientUpdateError) {
          messages.push(
            `Error al actualizar el cliente: ${clientUpdateError.message}`
          );
        }
      }
    }

    if (deletionSuccessful) {
      return res.status(200).json({
        success: true,
        message: "Documento eliminado exitosamente",
        data: {
          details: messages,
          documentName: documentName,
          documentId: actualDocumentId || documentId,
          clientName: clientName,
        },
      });
    } else {
      return res.status(404).json({
        success: false,
        message: "No se pudo eliminar el documento",
        data: {
          details: messages,
          documentName: documentName,
        },
      });
    }
  } catch (error) {
    console.error("Error en deleteDocument:", error);
    return res.status(500).json({
      success: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
}

/**
 * Verifica si un objeto tiene datos reales (no está vacío o solo tiene campos vacíos)
 */
function hasRealData(obj) {
  if (!obj || typeof obj !== "object") return false;

  // Si es un objeto con subpropiedades (como notes con subclientes)
  if (Object.keys(obj).length > 0) {
    for (const key in obj) {
      const value = obj[key];

      // Si el valor es un objeto, verificar recursivamente
      if (value && typeof value === "object") {
        if (hasRealData(value)) return true;
      }
      // Si el valor es un string no vacío
      else if (typeof value === "string" && value.trim() !== "") {
        return true;
      }
      // Si el valor es un número mayor a 0
      else if (typeof value === "number" && value > 0) {
        return true;
      }
      // Si el valor es booleano true
      else if (value === true) {
        return true;
      }
    }
    return false;
  }

  // Para objetos simples (como bill, upload_notes directos)
  if (obj.units && obj.units > 0) return true;
  if (obj.worker && obj.worker.trim() !== "") return true;
  if (obj.supervisor && obj.supervisor.trim() !== "") return true;

  return false;
}

/**
 * Cuenta cuántas notes tienen datos reales
 */
function countNotesWithRealData(notes) {
  if (!notes || typeof notes !== "object") return 0;

  let count = 0;
  for (const subclientName in notes) {
    if (hasRealData(notes[subclientName])) {
      count++;
    }
  }
  return count;
}

/**
 * Verifica estructuras vacías en el documento
 */
function checkEmptyStructures(documentWork) {
  const emptyStructures = [];

  if (documentWork.bill && !hasRealData(documentWork.bill)) {
    emptyStructures.push("bill");
  }
  if (documentWork.upload_notes && !hasRealData(documentWork.upload_notes)) {
    emptyStructures.push("upload_notes");
  }
  if (documentWork.open && !hasRealData(documentWork.open)) {
    emptyStructures.push("open");
  }
  if (documentWork.spr && !hasRealData(documentWork.spr)) {
    emptyStructures.push("spr");
  }
  if (documentWork.notes && Object.keys(documentWork.notes).length > 0) {
    const notesWithData = countNotesWithRealData(documentWork.notes);
    if (notesWithData === 0) {
      emptyStructures.push("notes (todas vacías)");
    }
  }

  return emptyStructures;
}

/**
 * Verifica si hay algún bonus con units distinto de 0 en la estructura del mes
 */
function checkBonusWithUnits(monthData) {
  if (!monthData || typeof monthData !== "object") return false;

  // Buscar recursivamente en toda la estructura del mes
  const searchForBonus = (obj) => {
    if (!obj || typeof obj !== "object") return false;

    // Verificar si encontramos un objeto bonus
    if (obj.bonus) {
      // Caso 1: Bonus como objeto estructurado {units, debt, state, etc.}
      if (typeof obj.bonus === "object" && obj.bonus.units !== undefined) {
        if (obj.bonus.units > 0) {
          console.log(`💰 Bonus con units encontrado: ${obj.bonus.units}`);
          return true;
        }
      }
      // Caso 2: Bonus como número directo (estructura legacy)
      else if (typeof obj.bonus === "number" && obj.bonus > 0) {
        console.log(`💰 Bonus numérico encontrado: ${obj.bonus}`);
        return true;
      }
      // Caso 3: Bonus como objeto con total_units (estructura de resumen)
      else if (
        typeof obj.bonus === "object" &&
        obj.bonus.total_units !== undefined
      ) {
        if (obj.bonus.total_units > 0) {
          console.log(
            `💰 Bonus con total_units encontrado: ${obj.bonus.total_units}`
          );
          return true;
        }
      }
    }

    // Buscar recursivamente en todas las propiedades del objeto
    for (const key in obj) {
      if (obj[key] && typeof obj[key] === "object" && key !== "bonus") {
        if (searchForBonus(obj[key])) {
          return true;
        }
      }
    }

    return false;
  };

  return searchForBonus(monthData);
}
