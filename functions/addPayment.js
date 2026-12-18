import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js";
import { updateWorkerResume } from "./updateWorkerResume.js";

// ==================== CONSTANTES Y CONFIGURACIÓN ====================
const WORK_TYPE_CONFIG = {
  bill: { workerField: "bill", clientField: "bill" },
  upload_notes: { workerField: "upload_notes", clientField: "upload_notes" },
  notes: { workerField: "notes", clientField: "notes" },
  open: { workerField: "open", clientField: "open", fixedUnits: 50 },
  spr: { workerField: "spr", clientField: "spr", fixedUnits: 25 },
};

const UNIT_CALCULATION = {
  worker: {
    1: 10,
    41: 20,
    76: 30,
    101: 40,
    161: 50,
    195: 60,
  },
  client: {
    unitsPerSubclient: 10,
    maxUnits: 60,
  },
};

// ==================== FUNCIONES AUXILIARES ====================
// ✅ FUNCIÓN PARA ESCAPAR NOMBRES DE DOCUMENTOS CON PUNTOS
function escapeDocumentName(documentName) {
  // Reemplazar puntos con un carácter seguro que no se use en queries
  return documentName.replace(/\./g, "___DOT___");
}

// ✅ FUNCIÓN COMPLEMENTARIA: Recuperar nombre original (para consultas)
function unescapeDocumentName(escapedName) {
  return escapedName.replace(/___DOT___/g, ".");
}

function deepMerge(target, source) {
  const result = { ...target };

  for (const key in source) {
    if (
      source[key] &&
      typeof source[key] === "object" &&
      !Array.isArray(source[key])
    ) {
      result[key] = deepMerge(result[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }

  return result;
}

// ==================== FUNCIÓN PRINCIPAL ====================
export async function addPayment(req, res) {
  try {
    const { paymentData } = req.body;

    console.log(
      "📥 Datos recibidos en addPayment:",
      JSON.stringify(paymentData, null, 2)
    );

    // Validación inicial
    const validationError = validatePaymentData(paymentData);
    if (validationError) {
      return res.status(400).json(validationError);
    }

    const {
      worker,
      supervisor,
      year,
      month,
      documentId,
      workType,
      clientId,
      clientName,
      documentName,
      workData,
    } = paymentData;

    // Obtener colecciones
    const database = await getDatabase();
    const collections = getCollections(database);

    // Procesar pago
    const result = await processPayment({
      worker,
      supervisor,
      year,
      month,
      documentId,
      workType,
      clientId,
      clientName,
      documentName,
      workData,
      collections,
    });

    if (!result.success) {
      return res.status(result.status || 500).json({
        success: false,
        message: result.message,
      });
    }

    // ✅ LLAMAR A calculateWorkPayments
    console.log(
      `🔄 Llamando a calculateWorkPayments para cliente: ${clientId}`
    );
    try {
      const calculationResult = await calculateWorkPayments(clientId);
      console.log("✅ calculateWorkPayments completado:", calculationResult);
      result.calculationResult = calculationResult;
    } catch (calculationError) {
      console.error("❌ Error en calculateWorkPayments:", calculationError);
      result.calculationError = calculationError.message;
    }

    // ✅ LLAMAR A updateWorkerResume PARA EL TRABAJADOR
    console.log(`🔄 Llamando a updateWorkerResume para trabajador: ${worker}`);
    try {
      const updatedWorkerPayment = await collections.paymentsCollection.findOne(
        {
          worker: worker,
          year: year,
          month: month,
        }
      );

      if (updatedWorkerPayment) {
        await updateWorkerResume(updatedWorkerPayment);
        console.log("✅ updateWorkerResume completado para trabajador");
        result.workerResumeUpdated = true;
      } else {
        console.log(
          "⚠️ No se encontró el pago del trabajador para actualizar el resumen"
        );
        result.workerResumeUpdated = false;
      }
    } catch (resumeError) {
      console.error(
        "❌ Error en updateWorkerResume (trabajador):",
        resumeError
      );
      result.workerResumeError = resumeError.message;
    }

    // ✅ LLAMAR A updateWorkerResume PARA EL SUPERVISOR (si existe)
    if (supervisor) {
      console.log(
        `🔄 Llamando a updateWorkerResume para supervisor: ${supervisor}`
      );
      try {
        const updatedSupervisorPayment =
          await collections.paymentsCollection.findOne({
            worker: supervisor,
            year: year,
            month: month,
          });

        if (updatedSupervisorPayment) {
          await updateWorkerResume(updatedSupervisorPayment);
          console.log("✅ updateWorkerResume completado para supervisor");
          result.supervisorResumeUpdated = true;
        } else {
          console.log(
            "⚠️ No se encontró el pago del supervisor para actualizar el resumen"
          );
          result.supervisorResumeUpdated = false;
        }
      } catch (resumeError) {
        console.error(
          "❌ Error en updateWorkerResume (supervisor):",
          resumeError
        );
        result.supervisorResumeError = resumeError.message;
      }
    }

    // Construir respuesta
    const response = buildResponse(result);
    console.log("✅ Proceso completado exitosamente");

    return res.status(result.existingPayment ? 200 : 201).json(response);
  } catch (error) {
    console.error("❌ Error en addPayment:", error);
    return res.status(500).json({
      success: false,
      message: `Error al procesar el pago: ${error.message}`,
    });
  }
}

// ==================== FUNCIONES DE VALIDACIÓN ====================
function validatePaymentData(paymentData) {
  if (!paymentData) {
    return {
      success: false,
      message: "paymentData es requerido en el body",
    };
  }

  const requiredFields = [
    "worker",
    "year",
    "month",
    "documentId",
    "workType",
    "clientId",
    "clientName",
    "documentName",
    "workData",
  ];

  const missingFields = requiredFields.filter((field) => !paymentData[field]);

  if (missingFields.length > 0) {
    return {
      success: false,
      message: `Datos incompletos: ${missingFields.join(", ")} son requeridos`,
    };
  }

  return null;
}

// ==================== FUNCIONES DE PROCESAMIENTO PRINCIPAL ====================
async function processPayment({
  worker,
  supervisor,
  year,
  month,
  documentId,
  workType,
  clientId,
  clientName,
  documentName,
  workData,
  collections,
}) {
  const {
    documentationCollection,
    idListCollection,
    paymentsCollection,
    clientsCollection,
  } = collections;

  // ✅ 1. VALIDACIÓN DE SEGURIDAD - Verificar que el documento no esté asignado a otros
  console.log("🔒 Iniciando validación de seguridad...");
  const securityValidation = await validateDocumentAssignment(
    documentationCollection,
    documentId,
    workType,
    worker,
    supervisor,
    workData
  );

  if (!securityValidation.success) {
    console.log(
      "❌ Validación de seguridad fallida:",
      securityValidation.message
    );
    return {
      success: false,
      status: 409,
      message: securityValidation.message,
    };
  }
  console.log("✅ Validación de seguridad exitosa");

  // 2. Buscar y validar documento
  const document = await documentationCollection.findOne({
    _id: new ObjectId(documentId),
  });

  if (!document) {
    return {
      success: false,
      status: 404,
      message: "Documento no encontrado en Documentation",
    };
  }

  console.log("✅ Documento encontrado:", document.name);

  // 3. Calcular unidades (considerando supervisión)
  const { workerUnits, clientUnits, supervisorUnits } = calculateUnits(
    document,
    workType,
    workData,
    supervisor
  );

  console.log(
    `💰 Unidades calculadas - Trabajador: ${workerUnits}, Supervisor: ${
      supervisorUnits || "N/A"
    }, Cliente: ${clientUnits}`
  );

  // 4. Validar y actualizar Documentation (con información de supervisión)
  const validationResult = await validateAndUpdateDocumentation(
    documentationCollection,
    documentId,
    workType,
    worker,
    supervisor,
    workData
  );

  if (!validationResult.success) {
    return { success: false, status: 409, message: validationResult.message };
  }

  // 5. Buscar o crear pago para el trabajador
  const paymentResult = await findOrCreatePayment({
    paymentsCollection,
    idListCollection,
    worker,
    year,
    month,
    clientName,
    documentName,
    workType,
    workData,
    workerUnits,
    document,
    supervisor,
  });

  if (!paymentResult.success) {
    return paymentResult;
  }

  // 6. Si hay supervisor, crear/actualizar pago para el supervisor
  let supervisorPaymentResult = null;
  if (supervisor && supervisorUnits > 0) {
    console.log(`👨‍💼 Procesando pago para supervisor: ${supervisor}`);

    supervisorPaymentResult = await findOrCreatePayment({
      paymentsCollection,
      idListCollection,
      worker: supervisor,
      year,
      month,
      clientName,
      documentName,
      workType,
      workData,
      workerUnits: supervisorUnits,
      document,
      supervisor,
      originalWorker: worker,
    });
  }

  // 7. Actualizar Clients
  await updateClientsCollection(
    clientsCollection,
    clientId,
    year,
    month,
    documentName,
    workType,
    clientUnits,
    workData,
    worker,
    supervisor
  );

  return {
    success: true,
    existingPayment: paymentResult.existingPayment,
    supervisorPayment: supervisorPaymentResult?.existingPayment || null,
    calculatedUnits: {
      worker: workerUnits,
      supervisor: supervisorUnits,
      client: clientUnits,
    },
    document,
  };
}

// ==================== FUNCIONES DE CÁLCULO ====================
function calculateUnits(document, workType, workData, supervisor) {
  let workerUnits = 0;
  let supervisorUnits = 0;
  let clientUnits = 0;

  if (workType === "bill") {
    const totalDocumentUnits = document.bill || 0;
    workerUnits = calculateWorkerPaymentUnits(totalDocumentUnits);
    clientUnits = calculateClientPaymentUnits(
      document.cantidad_subclientes || 0
    );
  } else if (workType === "upload_notes") {
    workerUnits = workData.units || 0;
    clientUnits = workData.units || 0; // ✅ CLIENTE: mismas unidades
  } else {
    const unitsData = calculateUnitsForWorkType(workData, workType);
    workerUnits = unitsData.totalUnits;
    clientUnits = unitsData.totalUnits; // ✅ CLIENTE: mismas unidades
  }

  // ✅ CORRECCIÓN: SOLO dividir unidades del trabajador, el cliente mantiene las mismas
  if (supervisor) {
    supervisorUnits = workerUnits / 2;
    workerUnits = workerUnits / 2;

    // ✅ REDONDEAR A 2 DECIMALES solo para trabajadores
    supervisorUnits = Math.round(supervisorUnits * 100) / 100;
    workerUnits = Math.round(workerUnits * 100) / 100;

    // ✅ CLIENTE: MANTENER unidades originales sin dividir
    // clientUnits NO se modifica
  }

  console.log(
    `🧮 Cálculo para ${workType} - Trabajador: ${workerUnits}u, Supervisor: ${supervisorUnits}u, Cliente: ${clientUnits}u`
  );

  return { workerUnits, clientUnits, supervisorUnits };
}

function calculateWorkerPaymentUnits(totalUnits) {
  const { worker } = UNIT_CALCULATION;
  const thresholds = Object.entries(worker)
    .map(([threshold, units]) => [parseInt(threshold), units])
    .sort((a, b) => b[0] - a[0]);

  for (const [threshold, units] of thresholds) {
    if (totalUnits >= threshold) {
      return units;
    }
  }
  return 0;
}

function calculateClientPaymentUnits(cantidadSubclientes) {
  const { unitsPerSubclient, maxUnits } = UNIT_CALCULATION.client;
  return Math.min(cantidadSubclientes * unitsPerSubclient, maxUnits);
}

function calculateUnitsForWorkType(workData, workType) {
  let totalUnits = 0;

  if (workType === "notes") {
    totalUnits = Object.values(workData).reduce((sum, subClient) => {
      return sum + (subClient.units || 0);
    }, 0);
  } else if (["open", "spr"].includes(workType)) {
    const config = WORK_TYPE_CONFIG[workType];
    totalUnits = Object.keys(workData).length * (config.fixedUnits || 0);
  } else {
    totalUnits = workData.units || 0;
  }

  return { totalUnits };
}

// ==================== FUNCIONES DE BASE DE DATOS ====================
function getCollections(database) {
  return {
    documentationCollection: database.collection("Documentation"),
    idListCollection: database.collection("ID_List"),
    paymentsCollection: database.collection("Workers_Payments"),
    clientsCollection: database.collection("Clients"),
  };
}

async function findOrCreatePayment({
  paymentsCollection,
  idListCollection,
  worker,
  year,
  month,
  clientName,
  documentName,
  workType,
  workData,
  workerUnits,
  document,
  supervisor = null,
  originalWorker = null,
}) {
  const paymentIds = await getPaymentIdsFromIdList(
    idListCollection,
    year,
    month
  );

  let existingPayment = null;
  if (paymentIds.length > 0) {
    const objectIds = paymentIds.map((id) => new ObjectId(id));
    const payments = await paymentsCollection
      .find({ _id: { $in: objectIds } })
      .toArray();
    existingPayment = payments.find((payment) => payment.worker === worker);
  }

  if (existingPayment) {
    console.log(`🔄 UPDATE - Actualizando pago existente para ${worker}`);
    await updateExistingPayment(
      paymentsCollection,
      existingPayment,
      clientName,
      documentName,
      workType,
      workData,
      worker,
      workerUnits,
      document,
      supervisor,
      originalWorker
    );
  } else {
    console.log(`🆕 CREATE - Creando nuevo pago para ${worker}`);
    existingPayment = await createNewPayment(
      paymentsCollection,
      worker,
      year,
      month,
      clientName,
      documentName,
      workType,
      workData,
      workerUnits,
      document,
      supervisor,
      originalWorker
    );
    await updateIdListWithNewPayment(
      idListCollection,
      year,
      month,
      existingPayment._id.toString()
    );
  }

  return { success: true, existingPayment };
}

async function createNewPayment(
  paymentsCollection,
  worker,
  year,
  month,
  clientName,
  documentName,
  workType,
  workData,
  workerUnits,
  document,
  supervisor = null,
  originalWorker = null
) {
  const workTypeStructure = {};

  const trabajadorDelTrabajo = originalWorker || worker;
  const supervisorDelTrabajo = supervisor;

  // ✅ ESCAPAR NOMBRE DEL DOCUMENTO CON PUNTOS
  const escapedDocumentName = escapeDocumentName(documentName);
  console.log(
    `🔧 Nombre documento escapado: ${documentName} → ${escapedDocumentName}`
  );

  if (["notes", "open", "spr"].includes(workType)) {
    const config = WORK_TYPE_CONFIG[workType];
    const result = {};

    Object.keys(workData).forEach((subClientKey) => {
      let units;
      if (workType === "notes") {
        const originalUnits = workData[subClientKey].units;
        units = supervisor ? originalUnits / 2 : originalUnits;
        units = Math.round(units * 100) / 100;
      } else {
        units = supervisor ? config.fixedUnits / 2 : config.fixedUnits;
        units = Math.round(units * 100) / 100;
      }

      const subClientData = {
        units: units,
        worker: trabajadorDelTrabajo,
      };

      if (supervisorDelTrabajo) {
        subClientData.supervisor = supervisorDelTrabajo;
      }

      result[subClientKey] = subClientData;
    });

    workTypeStructure[workType] = result;
  } else {
    // Para bill y upload_notes
    const workTypeData = {
      units: Math.round(workerUnits * 100) / 100,
      worker: trabajadorDelTrabajo,
    };

    if (supervisorDelTrabajo) {
      workTypeData.supervisor = supervisorDelTrabajo;
    }

    workTypeStructure[workType] = workTypeData;
  }

  const paymentData = {
    worker: worker,
    year,
    month,
    paid: 0,
    [clientName]: {
      [escapedDocumentName]: workTypeStructure, // ✅ Usar nombre escapado
    },
    created_at: new Date(),
    updated_at: new Date(),
  };

  console.log("🆕 Creando nuevo pago:", JSON.stringify(paymentData, null, 2));
  const result = await paymentsCollection.insertOne(paymentData);
  paymentData._id = result.insertedId;

  console.log("✅ Nuevo pago creado con ID:", result.insertedId);
  return paymentData;
}

async function updateExistingPayment(
  paymentsCollection,
  existingPayment,
  clientName,
  documentName,
  workType,
  workData,
  worker,
  workerUnits,
  document,
  supervisor = null,
  originalWorker = null
) {
  const updateFields = {};
  let hasChanges = false;

  const trabajadorDelTrabajo = originalWorker || worker;
  const supervisorDelTrabajo = supervisor;

  // ✅ ESCAPAR NOMBRE DEL DOCUMENTO
  const escapedDocumentName = escapeDocumentName(documentName);
  console.log(
    `🔧 Nombre documento escapado: ${documentName} → ${escapedDocumentName}`
  );

  const clientPath = clientName;
  const documentPath = `${clientName}.${escapedDocumentName}`;
  const workTypePath = `${clientName}.${escapedDocumentName}.${workType}`;

  let workTypeUpdateData;

  if (["notes", "open", "spr"].includes(workType)) {
    const config = WORK_TYPE_CONFIG[workType];
    const result = {};

    Object.keys(workData).forEach((subClientKey) => {
      let units;
      if (workType === "notes") {
        const originalUnits = workData[subClientKey].units;
        units = supervisor ? originalUnits / 2 : originalUnits;
        units = Math.round(units * 100) / 100;
      } else {
        units = supervisor ? config.fixedUnits / 2 : config.fixedUnits;
        units = Math.round(units * 100) / 100;
      }

      const subClientData = {
        units: units,
        worker: trabajadorDelTrabajo,
      };

      if (supervisorDelTrabajo) {
        subClientData.supervisor = supervisorDelTrabajo;
      }

      result[subClientKey] = subClientData;
    });

    workTypeUpdateData = result;
  } else {
    // Para bill y upload_notes
    const workTypeData = {
      units: Math.round(workerUnits * 100) / 100,
      worker: trabajadorDelTrabajo,
    };

    if (supervisorDelTrabajo) {
      workTypeData.supervisor = supervisorDelTrabajo;
    }

    workTypeUpdateData = {
      [workType]: workTypeData,
    };
  }

  // ✅ CORRECCIÓN CRÍTICA: SIEMPRE mantener la estructura consistente
  // Si no existe el cliente, crearlo
  if (!existingPayment[clientName]) {
    updateFields[clientPath] = {
      [escapedDocumentName]: {
        [workType]: workTypeUpdateData,
      },
    };
    hasChanges = true;
    console.log(`🆕 Creando nuevo cliente: ${clientName}`);
  }
  // Si no existe el documento, crearlo
  else if (!existingPayment[clientName][escapedDocumentName]) {
    updateFields[documentPath] = {
      [workType]: workTypeUpdateData,
    };
    hasChanges = true;
    console.log(`🆕 Creando nuevo documento: ${escapedDocumentName}`);
  }
  // Si existe el documento pero no existe este workType, crearlo
  else if (!existingPayment[clientName][escapedDocumentName][workType]) {
    updateFields[workTypePath] = workTypeUpdateData;
    hasChanges = true;
    console.log(`🆕 Creando nuevo workType: ${workType}`);
  }
  // Si existe todo, actualizar el workType específico
  else {
    const existingWorkData =
      existingPayment[clientName][escapedDocumentName][workType];

    if (["notes", "open", "spr"].includes(workType)) {
      const mergedData = { ...existingWorkData };

      Object.keys(workData).forEach((subClientKey) => {
        let existingWorkerInSubclient =
          mergedData[subClientKey]?.worker || mergedData[subClientKey];

        if (
          existingWorkerInSubclient &&
          typeof existingWorkerInSubclient === "object"
        ) {
          existingWorkerInSubclient = existingWorkerInSubclient.worker;
        }

        if (
          existingWorkerInSubclient &&
          existingWorkerInSubclient !== trabajadorDelTrabajo
        ) {
          throw new Error(
            `El subcliente ${subClientKey} ya está asignado a ${existingWorkerInSubclient}`
          );
        }

        let units;
        if (workType === "notes") {
          const originalUnits = workData[subClientKey].units;
          units = supervisor ? originalUnits / 2 : originalUnits;
          units = Math.round(units * 100) / 100;
        } else {
          const config = WORK_TYPE_CONFIG[workType];
          units = supervisor ? config.fixedUnits / 2 : config.fixedUnits;
          units = Math.round(units * 100) / 100;
        }

        const subClientData = {
          units: units,
          worker: trabajadorDelTrabajo,
        };

        if (supervisorDelTrabajo) {
          subClientData.supervisor = supervisorDelTrabajo;
        }

        mergedData[subClientKey] = subClientData;
      });

      updateFields[workTypePath] = mergedData;
      hasChanges = true;
      console.log(`🔄 Actualizando workType existente: ${workType}`);
    } else {
      // Para bill y upload_notes
      const existingInnerData =
        existingWorkData?.[workType] || existingWorkData;
      let existingWorkerInWorkType =
        existingInnerData?.worker || existingInnerData;

      if (
        existingWorkerInWorkType &&
        typeof existingWorkerInWorkType === "object"
      ) {
        existingWorkerInWorkType = existingWorkerInWorkType.worker;
      }

      console.log("🔍 Validando asignación existente:", {
        workType,
        existingWorkerInWorkType,
        trabajadorDelTrabajo,
        existingInnerData,
      });

      if (
        existingWorkerInWorkType &&
        existingWorkerInWorkType !== trabajadorDelTrabajo
      ) {
        throw new Error(
          `El trabajo ${workType} ya está asignado a ${existingWorkerInWorkType}`
        );
      }

      updateFields[workTypePath] = workTypeUpdateData;
      hasChanges = true;
      console.log(`🔄 Actualizando workType simple: ${workType}`);
    }
  }

  if (!hasChanges) {
    console.log("ℹ️ No hay cambios para actualizar");
    return;
  }

  console.log("🔄 Campos a actualizar:", JSON.stringify(updateFields, null, 2));

  const result = await paymentsCollection.updateOne(
    { _id: existingPayment._id },
    { $set: updateFields, $currentDate: { updated_at: true } }
  );

  console.log("✅ Pago existente actualizado correctamente:", {
    modifiedCount: result.modifiedCount,
    matchedCount: result.matchedCount,
  });
}

// ==================== FUNCIONES DE CLIENTES ====================
async function updateClientsCollection(
  clientsCollection,
  clientId,
  year,
  month,
  documentName,
  workType,
  clientUnits,
  workData,
  worker,
  supervisor = null
) {
  try {
    const client = await clientsCollection.findOne({
      _id: new ObjectId(clientId),
    });

    if (!client) {
      console.log(`⚠️ Cliente con ID ${clientId} no encontrado en Clients`);
      return { success: false };
    }

    console.log(`🔧 Actualizando cliente ID: ${clientId}`);

    const yearKey = `year_${year}`;

    // ✅ ESCAPAR NOMBRE DEL DOCUMENTO
    const escapedDocumentName = escapeDocumentName(documentName);
    console.log(
      `🔧 [Clients] Nombre documento escapado: ${documentName} → ${escapedDocumentName}`
    );

    // ✅ CORRECCIÓN: Pasar clientUnits ORIGINALES (sin dividir)
    const detailedData = getDetailedClientData(
      workData,
      workType,
      clientUnits,
      worker,
      supervisor
    );

    const updateQuery = buildClientUpdateQuery(
      client,
      yearKey,
      month,
      escapedDocumentName, // ✅ Pasar nombre escapado
      workType,
      detailedData
    );

    const result = await clientsCollection.updateOne(
      { _id: new ObjectId(clientId) },
      updateQuery
    );

    if (result.modifiedCount > 0) {
      console.log(`✅ Clients actualizado para cliente ID ${clientId}`);
      return { success: true };
    }

    console.log(`ℹ️ Cliente encontrado pero no modificado`);
    return { success: true };
  } catch (error) {
    console.error("❌ Error en updateClientsCollection:", error);
    return { success: false };
  }
}

function getDetailedClientData(
  workData,
  workType,
  specificUnits,
  worker,
  supervisor = null
) {
  const workTypeStructure = {};

  if (workType === "notes") {
    workTypeStructure[workType] = {};
    Object.keys(workData).forEach((subClientName) => {
      const originalUnits = workData[subClientName].units;
      // ✅ CORRECCIÓN: CLIENTE mantiene unidades ORIGINALES sin dividir
      let clientUnits = originalUnits; // NO se divide por supervisor

      workTypeStructure[workType][subClientName] = {
        units: clientUnits, // ✅ Unidades completas para el cliente
        worker: worker,
        ...(supervisor && { supervisor: supervisor }),
      };
    });
  } else if (["open", "spr"].includes(workType)) {
    workTypeStructure[workType] = {};
    const config = WORK_TYPE_CONFIG[workType];
    Object.keys(workData).forEach((subClientName) => {
      // ✅ CORRECCIÓN: CLIENTE mantiene unidades FIJAS completas
      let clientUnits = config.fixedUnits; // NO se divide por supervisor

      workTypeStructure[workType][subClientName] = {
        units: clientUnits, // ✅ Unidades completas para el cliente
        worker: worker,
        ...(supervisor && { supervisor: supervisor }),
      };
    });
  } else {
    // Para bill y upload_notes
    // ✅ CORRECCIÓN: CLIENTE mantiene unidades ORIGINALES sin dividir
    let clientUnits = specificUnits; // NO se divide por supervisor

    workTypeStructure[workType] = {
      [workType]: {
        units: clientUnits, // ✅ Unidades completas para el cliente
        worker: worker,
        ...(supervisor && { supervisor: supervisor }),
      },
    };
  }

  return { subClients: workTypeStructure, totalUnits: specificUnits };
}

function buildClientUpdateQuery(
  client,
  yearKey,
  month, // ✅ Recibir month como parámetro
  documentName,
  workType,
  detailedData
) {
  const updateQuery = {
    $set: {
      updated_at: new Date(),
      need_recalculate: true,
    },
  };

  // ✅ Formatear monthKey con cero inicial usando el parámetro month
  const formattedMonthKey = `month_${month.toString().padStart(2, "0")}`;

  const doitWorkPath = `${yearKey}.${formattedMonthKey}.doit_work.${documentName}`;

  if (!client[yearKey]) {
    updateQuery.$set[yearKey] = {
      [formattedMonthKey]: {
        documents: [documentName],
        doit_work: {
          [documentName]: detailedData.subClients,
        },
      },
    };
  } else if (!client[yearKey][formattedMonthKey]) {
    updateQuery.$set[`${yearKey}.${formattedMonthKey}`] = {
      documents: [documentName],
      doit_work: {
        [documentName]: detailedData.subClients,
      },
    };
  } else {
    // Actualizar documentos array si no existe
    const documentsPath = `${yearKey}.${formattedMonthKey}.documents`;
    if (!client[yearKey][formattedMonthKey].documents?.includes(documentName)) {
      updateQuery.$push = { [documentsPath]: documentName };
    }

    // Actualizar doit_work
    const existingDoitWork =
      client[yearKey]?.[formattedMonthKey]?.doit_work || {};
    const existingDocument = existingDoitWork[documentName] || {};

    // Merge profundo de las estructuras
    const mergedWork = deepMerge(existingDocument, detailedData.subClients);
    updateQuery.$set[`${doitWorkPath}`] = mergedWork;
  }

  return updateQuery;
}

// ==================== VALIDACIÓN DE SEGURIDAD ====================
async function validateDocumentAssignment(
  documentationCollection,
  documentId,
  workType,
  worker,
  supervisor,
  workData
) {
  try {
    const document = await documentationCollection.findOne({
      _id: new ObjectId(documentId),
    });

    if (!document) {
      return { success: false, message: "Documento no encontrado" };
    }

    const workers = document.workers || {};
    const existingWorkType = workers[workType];

    console.log(
      `🔒 Validando asignación para ${workType} en documento ${documentId}`
    );
    console.log(`📋 Estado actual:`, JSON.stringify(existingWorkType, null, 2));

    // Si no existe asignación previa, todo está bien
    if (!existingWorkType) {
      return { success: true };
    }

    if (["notes", "open", "spr"].includes(workType)) {
      // Validar para work types con subclientes
      const conflictingSubclients = [];

      Object.keys(workData).forEach((subClientKey) => {
        const existingAssignment = existingWorkType[subClientKey];

        if (existingAssignment) {
          let existingWorker = existingAssignment;
          let existingSupervisor = null;

          if (typeof existingAssignment === "object") {
            existingWorker = existingAssignment.worker;
            existingSupervisor = existingAssignment.supervisor;
          }

          // Verificar si el worker actual no coincide
          if (existingWorker && existingWorker !== worker) {
            conflictingSubclients.push({
              subClient: subClientKey,
              assignedTo: existingWorker,
              currentWorker: worker,
            });
          }

          // Verificar si hay supervisor y no coincide
          if (
            supervisor &&
            existingSupervisor &&
            existingSupervisor !== supervisor
          ) {
            conflictingSubclients.push({
              subClient: subClientKey,
              assignedSupervisor: existingSupervisor,
              currentSupervisor: supervisor,
            });
          }
        }
      });

      if (conflictingSubclients.length > 0) {
        const errorMessage = `Conflicto de asignación en ${workType}: ${conflictingSubclients
          .map((conflict) =>
            conflict.assignedTo
              ? `subcliente "${conflict.subClient}" ya asignado a ${conflict.assignedTo}`
              : `supervisor "${conflict.assignedSupervisor}" ya asignado a subcliente "${conflict.subClient}"`
          )
          .join(", ")}`;

        return { success: false, message: errorMessage };
      }
    } else {
      // ✅ CORRECCIÓN: Para upload_notes y bill
      let existingWorker = existingWorkType;
      let existingSupervisor = null;

      if (typeof existingWorkType === "object") {
        existingWorker = existingWorkType.worker;
        existingSupervisor = existingWorkType.supervisor;
      }

      console.log("🔍 Validando worker para bill/upload_notes:", {
        existingWorker,
        worker,
        existingWorkType,
      });

      // Verificar worker
      if (existingWorker && existingWorker !== worker) {
        return {
          success: false,
          message: `El trabajo ${workType} ya está asignado a ${existingWorker}`,
        };
      }

      // Verificar supervisor
      if (
        supervisor &&
        existingSupervisor &&
        existingSupervisor !== supervisor
      ) {
        return {
          success: false,
          message: `El trabajo ${workType} ya está supervisado por ${existingSupervisor}`,
        };
      }
    }

    return { success: true };
  } catch (error) {
    console.error("❌ Error en validateDocumentAssignment:", error);
    return { success: false, message: `Error de validación: ${error.message}` };
  }
}

async function validateAndUpdateDocumentation(
  documentationCollection,
  documentId,
  workType,
  worker,
  supervisor,
  workData
) {
  try {
    const document = await documentationCollection.findOne({
      _id: new ObjectId(documentId),
    });
    if (!document) {
      return { success: false, message: "Documento no encontrado" };
    }

    let workers = document.workers || {};

    if (["notes", "open", "spr"].includes(workType)) {
      if (!workers[workType]) workers[workType] = {};

      Object.keys(workData).forEach((subClientName) => {
        const existingAssignment = workers[workType][subClientName];

        let existingWorker = existingAssignment;
        if (existingAssignment && typeof existingAssignment === "object") {
          existingWorker = existingAssignment.worker;
        }

        if (existingWorker && existingWorker !== worker) {
          throw new Error(
            `El subcliente ${subClientName} ya está asignado a ${existingWorker}`
          );
        }

        if (supervisor) {
          workers[workType][subClientName] = {
            worker: worker,
            supervisor: supervisor,
          };
        } else {
          workers[workType][subClientName] = worker;
        }
      });
    } else {
      const existingAssignment = workers[workType];

      let existingWorker = existingAssignment;
      if (existingAssignment && typeof existingAssignment === "object") {
        existingWorker = existingAssignment.worker;
      }

      if (existingWorker && existingWorker !== worker) {
        throw new Error(
          `El trabajo ${workType} ya está asignado a ${existingWorker}`
        );
      }

      if (supervisor) {
        workers[workType] = {
          worker: worker,
          supervisor: supervisor,
        };
      } else {
        workers[workType] = worker;
      }
    }

    await documentationCollection.updateOne(
      { _id: new ObjectId(documentId) },
      { $set: { workers }, $currentDate: { updated_at: true } }
    );

    console.log(
      "✅ Documentation actualizado correctamente con información de supervisión"
    );
    return { success: true };
  } catch (error) {
    console.error("❌ Error en validateAndUpdateDocumentation:", error);
    throw error;
  }
}

async function getPaymentIdsFromIdList(idListCollection, year, month) {
  const yearKey = `year_${year}`;
  const monthKey = `month_${month}`;

  const idListDoc = await idListCollection.findOne({
    collection_name: "Workers_Payments",
  });

  return idListDoc?.ids?.[yearKey]?.[monthKey]?.ids || [];
}

async function updateIdListWithNewPayment(
  idListCollection,
  year,
  month,
  paymentId
) {
  const yearKey = `year_${year}`;
  const monthKey = `month_${month}`;

  const idListDoc = await idListCollection.findOne({
    collection_name: "Workers_Payments",
  });

  if (!idListDoc) {
    await idListCollection.insertOne({
      collection_name: "Workers_Payments",
      ids: { [yearKey]: { [monthKey]: { ids: [paymentId] } } },
    });
    console.log("✅ Nuevo documento ID_List creado");
    return;
  }

  const updatePath = `ids.${yearKey}.${monthKey}.ids`;
  const updateQuery = idListDoc.ids?.[yearKey]?.[monthKey]
    ? { $push: { [updatePath]: paymentId } }
    : { $set: { [updatePath]: [paymentId] } };

  await idListCollection.updateOne(
    { collection_name: "Workers_Payments" },
    updateQuery
  );

  console.log("✅ ID_List actualizado con nuevo pago");
}

function buildResponse(result) {
  const response = {
    success: true,
    message: result.existingPayment
      ? "Pago actualizado exitosamente"
      : "Pago creado exitosamente",
    data: result.existingPayment,
    calculatedUnits: result.calculatedUnits,
  };

  if (result.supervisorPayment) {
    response.supervisorPayment = result.supervisorPayment;
    response.message += " (incluyendo pago del supervisor)";
  }

  if (result.calculationResult) {
    response.calculationResult = result.calculationResult;
  }

  if (result.calculationError) {
    response.calculationError = result.calculationError;
    response.message =
      "Pago procesado pero con errores en el cálculo automático";
  }

  if (result.workerResumeUpdated !== undefined) {
    response.workerResumeUpdated = result.workerResumeUpdated;
  }

  if (result.workerResumeError) {
    response.workerResumeError = result.workerResumeError;
  }

  if (result.supervisorResumeUpdated !== undefined) {
    response.supervisorResumeUpdated = result.supervisorResumeUpdated;
  }

  if (result.supervisorResumeError) {
    response.supervisorResumeError = result.supervisorResumeError;
  }

  return response;
}
