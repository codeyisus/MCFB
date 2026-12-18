// Importación de dependencias y módulos necesarios
import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js";
import { updateWorkerResumeOnDelete } from "./updateWorkerResumeOnDelete.js";
import { updateDocumentationOnDeleteWork } from "./updateDocumentationOnDeleteWork.js";
import { updateClientsOnDeleteWork } from "./updateClientsOnDeleteWork.js";

// Función principal para eliminar trabajos del sistema
export async function deleteWork(req, res) {
  try {
    const { workData } = req.body;

    // ✅ NORMALIZAR LA CATEGORÍA AL INICIO
    if (workData.work && workData.work.category) {
      workData.work.category = normalizeCategory(workData.work.category);
    }

    validateWorkData(workData);

    // Obtener datos adicionales antes de procesar
    const additionalData = await getMoreData(workData);

    const workType = determineWorkType(workData.work);
    const { yearToUse, monthToUse } = getYearAndMonth(workData, additionalData);

    const paymentDeletionResult = await executeWorkDeletion(
      workData,
      workType,
      yearToUse,
      monthToUse
    );

    await verifyDeletionInWorkersPayments(
      workData,
      yearToUse,
      monthToUse,
      workType
    );
    const cleanupResult = await cleanupEmptyFields(
      workData,
      yearToUse,
      monthToUse
    );
    const [workerResumeResult, documentationResult, clientResult] =
      await Promise.all([
        updateWorkerResumeOnDelete(
          workData.work.worker,
          workData.clientName,
          workData.docName,
          monthToUse,
          yearToUse,
          workData.work.workType,
          additionalData.workerPaymentId,
          additionalData.supervisorPaymentId
        ),
        updateDocumentationOnDeleteWork({
          docName: workData.docName,
          category: workData.work.category,
          workType: workData.work.workType,
          supervisor: workData.work.supervisor,
          worker: workData.work.worker,
          type: workData.work.type,
        }),
        updateClientsOnDeleteWork({
          workData,
          worker: workData.work.worker,
          supervisor: workData.work.supervisor || null,
        }),
      ]);
    await calculateWorkPayments(additionalData.clientId.toString());

    return res.status(200).json({
      success: true,
      message: "Trabajo eliminado exitosamente",
      data: {
        workType,
        paymentDeletion: paymentDeletionResult,
        workerResumeUpdate: workerResumeResult,
        executionVerified: true,
        additionalData: {
          clientId: additionalData.clientId,
          documentationId: additionalData.documentationId,
          workerPaymentId: additionalData.workerPaymentId,
          supervisorPaymentId: additionalData.supervisorPaymentId,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: `Error al eliminar el trabajo: ${error.message}`,
    });
  }
}

// ✅ NUEVA FUNCIÓN: Normalizar categoría (convierte "_-_" a " - ")
function normalizeCategory(category) {
  if (!category || typeof category !== "string") {
    return category;
  }

  const normalized = category.replace(/_-_/g, " - ");

  if (normalized !== category) {
    console.log(`🔄 Categoría normalizada: "${category}" → "${normalized}"`);
  }

  return normalized;
}

// Función para obtener datos adicionales del cliente y documento
async function getMoreData(workData) {
  const database = await getDatabase();
  const idListCollection = database.collection("ID_List");
  const documentationCollection = database.collection("Documentation");
  const paymentsCollection = database.collection("Workers_Payments");

  console.log("🔍 Buscando datos para cliente:", workData.clientName);

  // Obtener ID del cliente
  const clientIdListDoc = await idListCollection.findOne({
    _id: new ObjectId("68bee45d2dfa297a6ccf1086"),
  });

  if (!clientIdListDoc || !clientIdListDoc.ids) {
    throw new Error("No se encontró la lista de IDs de clientes");
  }

  const clientData = clientIdListDoc.ids[workData.clientName];
  let clientId;

  if (clientData instanceof ObjectId) {
    clientId = clientData.toString();
    console.log("✅ ID encontrado como ObjectId directo:", clientId);
  } else if (clientData?.$oid) {
    clientId = clientData.$oid;
    console.log("✅ ID encontrado en objeto $oid:", clientId);
  } else {
    const availableClients = Object.keys(clientIdListDoc.ids);
    throw new Error(
      `No se encontró el ID para el cliente: "${
        workData.clientName
      }". Clientes disponibles: ${availableClients.join(", ")}`
    );
  }

  // Obtener ID del documento
  const docIdListDoc = await idListCollection.findOne({
    _id: new ObjectId("68d34577dcf63cab95e6d92f"),
  });

  let documentationId, yearFromDoc, monthFromDoc;

  if (docIdListDoc && docIdListDoc.ids) {
    for (const [yearKey, yearData] of Object.entries(docIdListDoc.ids)) {
      for (const [monthKey, monthData] of Object.entries(yearData)) {
        const docData = monthData[workData.docName];

        if (docData) {
          if (docData instanceof ObjectId) {
            documentationId = docData.toString();
          } else if (docData.$oid) {
            documentationId = docData.$oid;
          }

          if (documentationId) {
            yearFromDoc = yearKey.replace("year_", "");
            monthFromDoc = monthKey.replace("month_", "");
            break;
          }
        }
      }
      if (documentationId) break;
    }
  }

  if (!documentationId) {
    const documentationDoc = await documentationCollection.findOne({
      docName: workData.docName,
    });

    if (documentationDoc) {
      documentationId = documentationDoc._id.toString();
      yearFromDoc = documentationDoc.year;
      monthFromDoc = documentationDoc.month;
    } else {
      throw new Error(`No se encontró el documento: ${workData.docName}`);
    }
  }

  // Obtener IDs de actas de pagos
  console.log("🔍 Obteniendo IDs de actas de pagos...");
  const paymentIdListDoc = await idListCollection.findOne({
    _id: new ObjectId("68bee4b62dfa297a6ccf108d"),
  });

  let workerPaymentId = null;
  let supervisorPaymentId = null;

  if (paymentIdListDoc && paymentIdListDoc.ids) {
    const yearKey = `year_${yearFromDoc}`;
    const monthKey = `month_${monthFromDoc}`;

    console.log(`🔍 Buscando en: ${yearKey}.${monthKey}`);

    const paymentIdsArray = paymentIdListDoc.ids[yearKey]?.[monthKey]?.ids;

    if (paymentIdsArray && paymentIdsArray.length > 0) {
      console.log(`📋 IDs de actas encontrados: ${paymentIdsArray.length}`);

      const objectIds = paymentIdsArray.map((id) =>
        typeof id === "string" ? new ObjectId(id) : id
      );

      const paymentDocs = await paymentsCollection
        .find({
          _id: { $in: objectIds },
        })
        .toArray();

      console.log(`🔍 Analizando ${paymentDocs.length} actas...`);

      for (const doc of paymentDocs) {
        console.log(
          `📄 Revisando acta: ${doc._id} - Trabajador: ${doc.worker}`
        );

        if (doc.worker === workData.work.worker) {
          workerPaymentId = doc._id;
          console.log(
            `✅ ID de acta del trabajador encontrado: ${workerPaymentId}`
          );
        }

        if (
          workData.work.supervisor &&
          doc.worker === workData.work.supervisor
        ) {
          supervisorPaymentId = doc._id;
          console.log(
            `✅ ID de acta del supervisor encontrado: ${supervisorPaymentId}`
          );
        }

        if (
          workerPaymentId &&
          (!workData.work.supervisor || supervisorPaymentId)
        ) {
          break;
        }
      }

      if (!workerPaymentId) {
        console.warn(
          `⚠️ No se encontró acta para el trabajador: ${workData.work.worker}`
        );
        console.log("📋 Trabajadores disponibles en las actas:");
        paymentDocs.forEach((doc) =>
          console.log(`   - ${doc.worker} (${doc._id})`)
        );
      }

      if (workData.work.supervisor && !supervisorPaymentId) {
        console.warn(
          `⚠️ No se encontró acta para el supervisor: ${workData.work.supervisor}`
        );
      }
    } else {
      console.log(
        "⚠️ No se encontraron IDs de actas para el mes/año especificado"
      );
    }
  } else {
    console.log("⚠️ No se encontró el documento de IDs de pagos");
  }

  console.log("🎯 RESULTADO FINAL DE BÚSQUEDA:");
  console.log(`- Worker: ${workData.work.worker} → ID: ${workerPaymentId}`);
  console.log(
    `- Supervisor: ${workData.work.supervisor} → ID: ${supervisorPaymentId}`
  );

  return {
    clientId: new ObjectId(clientId),
    documentationId: new ObjectId(documentationId),
    yearFromDoc,
    monthFromDoc,
    workerPaymentId: workerPaymentId,
    supervisorPaymentId: supervisorPaymentId,
  };
}

// Función mejorada para limpiar campos vacíos en trabajador Y supervisor
async function cleanupEmptyFields(workData, yearToUse, monthToUse) {
  const database = await getDatabase();
  const paymentsCollection = database.collection("Workers_Payments");

  console.log("🧹 Iniciando limpieza de campos vacíos...");

  const workersToClean = [workData.work.worker];

  if (workData.work.supervisor) {
    workersToClean.push(workData.work.supervisor);
    console.log(
      `👥 Limpiando tanto trabajador como supervisor: ${workersToClean.join(
        ", "
      )}`
    );
  } else {
    console.log(`👤 Limpiando solo trabajador: ${workersToClean[0]}`);
  }

  const cleanupResults = [];

  for (const workerName of workersToClean) {
    console.log(`\n🔍 Procesando limpieza para: ${workerName}`);

    const workerDoc = await paymentsCollection.findOne({
      worker: workerName,
      year: yearToUse,
      month: monthToUse,
    });

    if (!workerDoc) {
      console.log(`❌ No se encontró documento para ${workerName}`);
      cleanupResults.push({
        worker: workerName,
        success: false,
        message: "Documento no encontrado",
      });
      continue;
    }

    console.log(
      `📄 Documento de ${workerName} antes de limpieza:`,
      JSON.stringify(workerDoc, null, 2)
    );

    let hasChanges = false;
    const updateOperations = {};

    for (const [clientName, clientData] of Object.entries(workerDoc)) {
      if (
        [
          "_id",
          "worker",
          "year",
          "month",
          "paid",
          "created_at",
          "updated_at",
        ].includes(clientName)
      ) {
        continue;
      }

      if (typeof clientData === "object" && clientData !== null) {
        const cleanedClient = cleanClientStructure(clientData);

        if (Object.keys(cleanedClient).length === 0) {
          updateOperations[`$unset`] = updateOperations[`$unset`] || {};
          updateOperations[`$unset`][clientName] = "";
          hasChanges = true;
          console.log(
            `🗑️ [${workerName}] Cliente ${clientName} quedó vacío - eliminando`
          );
        } else if (
          JSON.stringify(cleanedClient) !== JSON.stringify(clientData)
        ) {
          updateOperations[`$set`] = updateOperations[`$set`] || {};
          updateOperations[`$set`][clientName] = cleanedClient;
          hasChanges = true;
          console.log(
            `🔄 [${workerName}] Cliente ${clientName} tiene cambios - actualizando`
          );
        }
      }
    }

    if (hasChanges) {
      console.log(
        `📝 [${workerName}] Operaciones de actualización:`,
        JSON.stringify(updateOperations, null, 2)
      );

      const result = await paymentsCollection.updateOne(
        { _id: workerDoc._id },
        {
          ...updateOperations,
          $currentDate: { updated_at: true },
        }
      );

      console.log(
        `✅ [${workerName}] Resultado de limpieza:`,
        result.modifiedCount > 0 ? "EXITOSO" : "SIN CAMBIOS"
      );

      cleanupResults.push({
        worker: workerName,
        success: true,
        modifiedCount: result.modifiedCount,
        message:
          result.modifiedCount > 0
            ? "Campos vacíos eliminados"
            : "Sin cambios necesarios",
      });
    } else {
      console.log(
        `ℹ️ [${workerName}] No se encontraron campos vacíos para limpiar`
      );
      cleanupResults.push({
        worker: workerName,
        success: true,
        modifiedCount: 0,
        message: "No se encontraron campos vacíos para limpiar",
      });
    }
  }

  return cleanupResults;
}

// Función específica para limpiar la estructura cliente -> documento -> tipo_trabajo
function cleanClientStructure(clientData) {
  const cleanedClient = {};

  for (const [docName, docData] of Object.entries(clientData)) {
    if (typeof docData === "object" && docData !== null) {
      const cleanedDoc = cleanDocumentStructure(docData);

      if (Object.keys(cleanedDoc).length > 0) {
        cleanedClient[docName] = cleanedDoc;
      } else {
        console.log(`📄 Documento ${docName} quedó vacío - eliminando`);
      }
    } else {
      cleanedClient[docName] = docData;
    }
  }

  return cleanedClient;
}

// Función para limpiar la estructura del documento -> tipo_trabajo
function cleanDocumentStructure(docData) {
  const cleanedDoc = {};

  for (const [workType, workData] of Object.entries(docData)) {
    if (typeof workData === "object" && workData !== null) {
      if (Object.keys(workData).length > 0) {
        const hasNonEmptyFields = Object.values(workData).some(
          (value) =>
            value !== null &&
            value !== undefined &&
            !(typeof value === "object" && Object.keys(value).length === 0)
        );

        if (hasNonEmptyFields) {
          cleanedDoc[workType] = workData;
        } else {
          console.log(`🔧 Tipo trabajo ${workType} quedó vacío - eliminando`);
        }
      } else {
        console.log(`🔧 Tipo trabajo ${workType} está vacío - eliminando`);
      }
    } else if (workData !== null && workData !== undefined) {
      cleanedDoc[workType] = workData;
    }
  }

  return cleanedDoc;
}

// Función para ejecutar la eliminación según el tipo de trabajo
async function executeWorkDeletion(workData, workType, yearToUse, monthToUse) {
  const deletionStrategies = {
    supervision: deleteSupervision,
    supervised: deleteWorkWithSupervision,
    normal: deleteNormalWork,
  };

  const deletionFunction = deletionStrategies[workType] || deleteNormalWork;
  return await deletionFunction(workData, yearToUse, monthToUse);
}

// Función para obtener año y mes del trabajo
function getYearAndMonth(workData, additionalData = null) {
  let yearToUse, monthToUse;

  if (additionalData?.yearFromDoc && additionalData?.monthFromDoc) {
    yearToUse = additionalData.yearFromDoc;
    monthToUse = additionalData.monthFromDoc;
  } else if (workData.work?.year && workData.work?.month) {
    yearToUse = workData.work.year;
    monthToUse = workData.work.month;
  } else if (workData.year && workData.month) {
    yearToUse = workData.year;
    monthToUse = workData.month;
  } else {
    const now = new Date();
    yearToUse = now.getFullYear().toString();
    monthToUse = (now.getMonth() + 1).toString();
  }

  return {
    yearToUse: yearToUse.toString(),
    monthToUse: monthToUse.toString(),
  };
}

// Función para verificar que la eliminación se realizó correctamente en la base de datos
async function verifyDeletionInWorkersPayments(
  workData,
  year,
  month,
  workType
) {
  const database = await getDatabase();
  const paymentsCollection = database.collection("Workers_Payments");

  // ✅ AHORA USA " - " (formato normalizado)
  const categoryParts = workData.work.category.split(" - ");
  const mainCategory = categoryParts[0];
  const workPath = buildWorkPath(workData, mainCategory);

  const verificationStrategies = {
    supervision: async () => {
      const supervisorDoc = await paymentsCollection.findOne({
        worker: workData.work.supervisor,
        year,
        month,
      });

      if (
        supervisorDoc &&
        getNestedValue(supervisorDoc, workPath) !== undefined
      ) {
        throw new Error(
          `La eliminación de supervisión no se completó para ${workData.work.supervisor}`
        );
      }
    },

    supervised: async () => {
      const [workerDoc, supervisorDoc] = await Promise.all([
        paymentsCollection.findOne({
          worker: workData.work.worker,
          year,
          month,
        }),
        paymentsCollection.findOne({
          worker: workData.work.supervisor,
          year,
          month,
        }),
      ]);

      if (workerDoc && getNestedValue(workerDoc, workPath) !== undefined) {
        throw new Error(
          `La eliminación no se completó para ${workData.work.worker}`
        );
      }

      if (
        supervisorDoc &&
        getNestedValue(supervisorDoc, workPath) !== undefined
      ) {
        throw new Error(
          `La eliminación de supervisión no se completó para ${workData.work.supervisor}`
        );
      }
    },

    normal: async () => {
      const workerDoc = await paymentsCollection.findOne({
        worker: workData.work.worker,
        year,
        month,
      });

      if (workerDoc && getNestedValue(workerDoc, workPath) !== undefined) {
        throw new Error(
          `La eliminación no se completó para ${workData.work.worker}`
        );
      }
    },
  };

  const verificationFunction =
    verificationStrategies[workType] || verificationStrategies.normal;
  await verificationFunction();
}

// Función auxiliar para obtener valores anidados en objetos
function getNestedValue(obj, path) {
  return path.split(".").reduce((current, key) => current && current[key], obj);
}

// Función de validación de datos del trabajo
function validateWorkData(workData) {
  const requiredFields = ["work", "clientName", "docName"];
  const missingFields = requiredFields.filter((field) => !workData[field]);

  if (missingFields.length > 0) {
    throw new Error(`Datos incompletos: ${missingFields.join(", ")}`);
  }

  if (!workData.work.worker) {
    throw new Error("Worker no especificado en work data");
  }

  if (!workData.work.category) {
    throw new Error("Category no especificada en work data");
  }

  const validWorkTypes = ["Normal", "Supervisado", "Supervisor"];
  if (
    !workData.work.workType ||
    !validWorkTypes.includes(workData.work.workType)
  ) {
    throw new Error(
      `WorkType inválido: ${
        workData.work.workType
      }. Debe ser: ${validWorkTypes.join(", ")}`
    );
  }
}

// Función para determinar el tipo de trabajo
function determineWorkType(work) {
  const workTypeMap = {
    Normal: "normal",
    Supervisado: "supervised",
    Supervisor: "supervision",
  };

  return workTypeMap[work.workType] || "normal";
}

// ✅ FUNCIÓN ORIGINAL: Construir la ruta del trabajo en la base de datos (usa " - ")
function buildWorkPath(workData, mainCategory) {
  const { clientName, docName, work } = workData;

  if (["upload_notes", "bill"].includes(mainCategory)) {
    return `${clientName}.${docName}.${mainCategory}.${mainCategory}`;
  }

  // ✅ MANTIENE " - " (formato original)
  const categoryParts = work.category.split(" - ");
  const specificWorker = categoryParts[1] || work.worker;

  return specificWorker && specificWorker !== work.worker
    ? `${clientName}.${docName}.${mainCategory}.${specificWorker}`
    : `${clientName}.${docName}.${mainCategory}`;
}

// ✅ FUNCIÓN ORIGINAL: Construir path específico para el trabajador (usa " - ")
function buildWorkPathForWorker(workData, mainCategory) {
  const { clientName, docName, work } = workData;

  if (["upload_notes", "bill"].includes(mainCategory)) {
    return `${clientName}.${docName}.${mainCategory}.${mainCategory}`;
  }

  // ✅ MANTIENE " - " (formato original)
  const categoryParts = work.category.split(" - ");
  const specificWorker = categoryParts[1] || work.worker;

  return specificWorker && specificWorker !== work.worker
    ? `${clientName}.${docName}.${mainCategory}.${specificWorker}`
    : `${clientName}.${docName}.${mainCategory}`;
}

// ✅ FUNCIÓN ORIGINAL: Eliminar trabajo de supervisión (usa " - ")
async function deleteSupervision(workData, year, month) {
  const database = await getDatabase();
  const paymentsCollection = database.collection("Workers_Payments");

  // ✅ MANTIENE " - " (formato original)
  const mainCategory = workData.work.category.split(" - ")[0];
  const supervisorPath = buildWorkPath(workData, mainCategory);
  const workerPath = buildWorkPathForWorker(workData, mainCategory);

  console.log(`🔧 Eliminando supervisión:`);
  console.log(`   - Supervisor path: ${supervisorPath}`);
  console.log(`   - Worker path: ${workerPath}`);

  const [supervisorResult, workerResult] = await Promise.all([
    paymentsCollection.updateOne(
      {
        worker: workData.work.supervisor,
        year,
        month,
      },
      {
        $unset: { [supervisorPath]: "" },
        $currentDate: { updated_at: true },
      }
    ),
    paymentsCollection.updateOne(
      {
        worker: workData.work.worker,
        year,
        month,
      },
      {
        $unset: { [`${workerPath}.supervisor`]: "" },
        $currentDate: { updated_at: true },
      }
    ),
  ]);

  console.log(`✅ Resultados de eliminación de supervisión:`);
  console.log(
    `   - Supervisor: ${supervisorResult.modifiedCount} modificaciones`
  );
  console.log(`   - Trabajador: ${workerResult.modifiedCount} modificaciones`);

  return {
    success:
      supervisorResult.modifiedCount > 0 || workerResult.modifiedCount > 0,
    action: "supervision_removed_from_both",
    details: {
      supervisorUpdated: supervisorResult.modifiedCount > 0,
      workerUpdated: workerResult.modifiedCount > 0,
      supervisorModifications: supervisorResult.modifiedCount,
      workerModifications: workerResult.modifiedCount,
      supervisor: workData.work.supervisor,
      supervised: workData.work.worker,
    },
  };
}

// ✅ FUNCIÓN ORIGINAL: Eliminar trabajo normal (usa " - ")
async function deleteNormalWork(workData, year, month) {
  const database = await getDatabase();
  const paymentsCollection = database.collection("Workers_Payments");

  // ✅ MANTIENE " - " (formato original)
  const mainCategory = workData.work.category.split(" - ")[0];
  const workPath = buildWorkPath(workData, mainCategory);

  const result = await paymentsCollection.updateOne(
    {
      worker: workData.work.worker,
      year,
      month,
    },
    {
      $unset: { [workPath]: "" },
      $currentDate: { updated_at: true },
    }
  );

  return {
    success: result.modifiedCount > 0,
    action: "normal_deletion",
    details: {
      documentsModified: result.modifiedCount,
      workPath,
      mainCategory,
    },
  };
}

// ✅ FUNCIÓN ORIGINAL: Eliminar trabajo supervisado (usa " - ")
async function deleteWorkWithSupervision(workData, year, month) {
  const database = await getDatabase();
  const paymentsCollection = database.collection("Workers_Payments");

  // ✅ MANTIENE " - " (formato original)
  const mainCategory = workData.work.category.split(" - ")[0];
  const workPath = buildWorkPath(workData, mainCategory);

  const [workDeletionResult, supervisorResult] = await Promise.all([
    paymentsCollection.updateOne(
      { worker: workData.work.worker, year, month },
      { $unset: { [workPath]: "" }, $currentDate: { updated_at: true } }
    ),
    paymentsCollection.updateOne(
      { worker: workData.work.supervisor, year, month },
      { $unset: { [workPath]: "" }, $currentDate: { updated_at: true } }
    ),
  ]);

  return {
    success:
      workDeletionResult.modifiedCount > 0 ||
      supervisorResult.modifiedCount > 0,
    action: "supervised_deletion",
    details: {
      workDeleted: workDeletionResult.modifiedCount > 0,
      supervisorReferenceRemoved: supervisorResult.modifiedCount > 0,
    },
  };
}
