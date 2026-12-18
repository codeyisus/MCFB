import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

/**
 * Función para eliminar trabajos del documento del cliente con lógica compleja
 * ✅ MODIFICADO: Ahora recibe worker y supervisor explícitamente
 */
export async function updateClientsOnDeleteWork({
  workData,
  worker,
  supervisor,
}) {
  try {
    const { clientName, docName } = workData;
    const work = workData.work;

    console.log(
      "🏢 Iniciando actualización de cliente por eliminación de trabajo"
    );
    console.log("📦 Datos recibidos:", {
      cliente: clientName,
      documento: docName,
      trabajador: worker, // ✅ Usando el parámetro explícito
      supervisor: supervisor, // ✅ Usando el parámetro explícito
      tipoTrabajo: work.workType,
      unidades: work.units,
      categoria: work.category,
    });

    // Determinar el tipo de trabajo
    const workType = determineWorkTypeForClient(work);
    console.log(`🔍 Tipo de trabajo para cliente: ${workType}`);

    // 🔥 PRIMERO OBTENER YEAR Y MONTH INDEPENDIENTEMENTE DEL TIPO DE TRABAJO
    console.log("🔍 Obteniendo año y mes del documento...");
    const { documentId, year, month } = await getDocumentIdAndInfoFromIndex(
      docName
    );
    console.log(`📅 Año obtenido: ${year}, Mes obtenido: ${month}`);

    // NO actualizar cliente si es solo una supervisión
    if (workType === "supervision") {
      console.log(
        "⏭️  No se actualiza cliente - es solo eliminación de supervisión"
      );
      return {
        success: true,
        action: "no_action",
        message:
          "No se requiere actualización de cliente para eliminación de supervisión",
        clientUpdated: false,
        year: year,
        month: month,
        documentId: documentId,
      };
    }

    // 1. Obtener ID del cliente desde ID_List
    const clientId = await getClientIdFromIndex(clientName);
    console.log(`🔑 ID del cliente obtenido: ${clientId}`);

    if (!clientId) {
      throw new Error(`No se encontró el ID para el cliente: ${clientName}`);
    }

    console.log(`🔑 ID del documento obtenido: ${documentId}`);
    console.log(`📅 Año real: ${year}, Mes real: ${month}`);

    if (!documentId) {
      throw new Error(`No se encontró el ID para el documento: ${docName}`);
    }

    // 3. Obtener información adicional del documento para bill/upload_notes
    const documentInfo = await getDocumentInfo(documentId);
    console.log("📋 Información del documento:", documentInfo);

    // 4. Construir el path en el documento del cliente usando el año y mes reales
    const path = buildClientPathFromRealData(year, month, docName);
    console.log(`🗺️  Path construido: ${path}`);

    // 5. Ejecutar la eliminación según el tipo de trabajo
    // ✅ PASAR worker y supervisor a executeDeletionInClient
    const deletionResult = await executeDeletionInClient({
      clientId,
      path,
      work,
      workCategory: work.category,
      documentInfo,
      worker, // ✅ Nuevo parámetro
      supervisor, // ✅ Nuevo parámetro
    });

    console.log("✅ Eliminación en cliente completada");
    return {
      success: true,
      action: deletionResult.action,
      message: "Trabajo eliminado del documento del cliente exitosamente",
      clientUpdated: true,
      year: year,
      month: month,
      documentId: documentId,
      details: {
        client: clientName,
        document: docName,
        worker: worker, // ✅ Usando parámetro explícito
        supervisor: supervisor, // ✅ Usando parámetro explícito
        unitsRemoved: work.units,
        workType: workType,
        path: path,
        deletionType: deletionResult.deletionType,
        year: year,
        month: month,
      },
    };
  } catch (error) {
    console.error("❌ Error al actualizar cliente:", error.message);
    return {
      success: false,
      action: "error",
      message: `Error al actualizar cliente: ${error.message}`,
      clientUpdated: false,
      year: null,
      month: null,
      error: error.message,
    };
  }
}

/**
 * Obtiene el ID del cliente desde la colección ID_List
 */
async function getClientIdFromIndex(clientName) {
  console.log(`🔍 Buscando ID del cliente: "${clientName}"`);

  const db = await getDatabase();
  const idListCollection = db.collection("ID_List");

  const clientIdsDocument = await idListCollection.findOne({
    _id: new ObjectId("68bee45d2dfa297a6ccf1086"),
  });

  console.log(
    "📄 Documento de IDs de clientes encontrado:",
    clientIdsDocument ? "Sí" : "No"
  );

  if (!clientIdsDocument) {
    throw new Error("Documento de IDs de clientes no encontrado");
  }

  if (!clientIdsDocument.ids) {
    console.log("❌ Campo 'ids' no encontrado en el documento");
    throw new Error("Campo 'ids' no encontrado en el documento de IDs");
  }

  // Debug: mostrar todas las claves disponibles
  console.log(
    "🔑 Claves disponibles en ids:",
    Object.keys(clientIdsDocument.ids)
  );

  // Buscar el cliente
  const clientData = clientIdsDocument.ids[clientName];
  console.log("📋 Datos del cliente encontrados:", clientData);
  console.log("📋 Tipo de datos:", typeof clientData);

  if (!clientData) {
    // Intentar buscar con diferentes variaciones
    const availableClients = Object.keys(clientIdsDocument.ids);
    const matchingClient = availableClients.find(
      (name) => name.includes(clientName) || clientName.includes(name)
    );

    if (matchingClient) {
      console.log(
        `🔄 Encontrado cliente similar: "${matchingClient}" en lugar de "${clientName}"`
      );
      const matchedData = clientIdsDocument.ids[matchingClient];
      return extractObjectId(matchedData);
    }

    throw new Error(
      `Cliente '${clientName}' no encontrado en el índice. Clientes disponibles: ${availableClients.join(
        ", "
      )}`
    );
  }

  return extractObjectId(clientData);
}

/**
 * Obtiene el ID del documento y su información real (año y mes) desde Documentation
 */
async function getDocumentIdAndInfoFromIndex(docName) {
  console.log(`🔍 Buscando ID del documento: "${docName}"`);

  const db = await getDatabase();
  const idListCollection = db.collection("ID_List");

  const docIdsDocument = await idListCollection.findOne({
    _id: new ObjectId("68d34577dcf63cab95e6d92f"),
  });

  console.log(
    "📄 Documento de IDs de documentos encontrado:",
    docIdsDocument ? "Sí" : "No"
  );

  if (!docIdsDocument || !docIdsDocument.ids) {
    throw new Error(
      "Documento de IDs de documentos no encontrado o campo 'ids' faltante"
    );
  }

  // Buscar el documento en toda la estructura sin asumir año/mes
  let documentId = null;
  let yearFound = null;
  let monthFound = null;

  // Recorrer todos los años
  for (const [yearKey, yearData] of Object.entries(docIdsDocument.ids)) {
    if (yearKey.startsWith("year_")) {
      // Recorrer todos los meses en este año
      for (const [monthKey, monthData] of Object.entries(yearData)) {
        if (monthKey.startsWith("month_")) {
          // Buscar el documento por nombre exacto
          if (monthData[docName]) {
            documentId = extractObjectId(monthData[docName]);
            yearFound = yearKey.replace("year_", "");
            monthFound = monthKey.replace("month_", "");
            console.log(`🎯 Documento encontrado en: ${yearKey}.${monthKey}`);
            break;
          }

          // Buscar por coincidencia parcial si no encuentra exacto
          const availableDocuments = Object.keys(monthData);
          const matchingDoc = availableDocuments.find(
            (doc) => doc.includes(docName) || docName.includes(doc)
          );

          if (matchingDoc) {
            console.log(
              `🔄 Encontrado documento similar: "${matchingDoc}" en lugar de "${docName}"`
            );
            documentId = extractObjectId(monthData[matchingDoc]);
            yearFound = yearKey.replace("year_", "");
            monthFound = monthKey.replace("month_", "");
            console.log(`🎯 Documento encontrado en: ${yearKey}.${monthKey}`);
            break;
          }
        }
      }
      if (documentId) break;
    }
  }

  if (!documentId) {
    throw new Error(
      `Documento '${docName}' no encontrado en ningún año/mes del índice`
    );
  }

  // Si no encontramos año/mes en el índice, obtenerlos del documento real
  if (!yearFound || !monthFound) {
    console.log("🔍 Obteniendo año y mes del documento real...");
    const documentInfo = await getDocumentInfo(documentId);
    yearFound = documentInfo.year;
    monthFound = documentInfo.month;
  }

  return {
    documentId,
    year: yearFound,
    month: monthFound,
  };
}

/**
 * Función auxiliar para extraer ObjectId de diferentes estructuras
 */
function extractObjectId(data) {
  console.log("🔧 Extrayendo ObjectId de:", data);

  if (!data) {
    return null;
  }

  // Caso 1: Es directamente un ObjectId de MongoDB
  if (data instanceof ObjectId) {
    console.log("✅ ObjectId directo encontrado");
    return data.toString();
  }

  // Caso 2: Tiene la estructura { $oid: "..." }
  if (data.$oid && typeof data.$oid === "string") {
    console.log("✅ Estructura { $oid: '...' } encontrada");
    return data.$oid;
  }

  // Caso 3: Es un string que parece ObjectId
  if (typeof data === "string" && /^[0-9a-fA-F]{24}$/.test(data)) {
    console.log("✅ String de ObjectId encontrado");
    return data;
  }

  // Caso 4: Es un objeto con _id o id
  if (data._id) {
    return extractObjectId(data._id);
  }
  if (data.id) {
    return extractObjectId(data.id);
  }

  console.log("❌ No se pudo extraer ObjectId de la estructura:", data);
  throw new Error(
    `Estructura no reconocida para ObjectId: ${JSON.stringify(data)}`
  );
}

/**
 * Obtiene información del documento desde la colección Documentation
 */
async function getDocumentInfo(documentId) {
  console.log(`🔍 Obteniendo información del documento: ${documentId}`);

  const db = await getDatabase();
  const documentationCollection = db.collection("Documentation");

  const document = await documentationCollection.findOne({
    _id: new ObjectId(documentId),
  });

  if (!document) {
    throw new Error(
      `Documento con ID ${documentId} no encontrado en la colección Documentation`
    );
  }

  console.log("📄 Campos del documento encontrado:", Object.keys(document));
  console.log("📅 Año real del documento:", document.year);
  console.log("📅 Mes real del documento:", document.month);

  return {
    year: document.year,
    month: document.month,
    we_do_the_bill: document.we_do_the_bill || false,
    upload_to_system: document.upload_to_system || false,
  };
}

/**
 * Construye el path en el documento del cliente usando el año y mes reales
 */
function buildClientPathFromRealData(year, month, docName) {
  const yearKey = `year_${year}`;
  const monthKey = `month_${parseInt(month)}`; // Asegurar formato correcto

  // El path base es: year_XXXX.month_XX.doit_work.nombre_documento
  return `${yearKey}.${monthKey}.doit_work.${docName}`;
}

/**
 * Ejecuta la eliminación específica según el tipo de trabajo
 */
async function executeDeletionInClient({
  clientId,
  path,
  work,
  workCategory,
  documentInfo,
  worker, // ✅ Nuevo parámetro
  supervisor, // ✅ Nuevo parámetro
}) {
  console.log(`🔧 Ejecutando eliminación para categoría: ${workCategory}`);
  console.log(`📍 Path completo: ${path}.${workCategory}`);
  console.log(`👤 Trabajador: ${worker}, Supervisor: ${supervisor}`); // ✅ Log mejorado

  const db = await getDatabase();
  const clientsCollection = db.collection("Clients");

  let updateQuery;
  let deletionType;

  // Extraer la subcategoría específica (ej: "spr - Dilcia Ramos" → "spr")
  const mainCategory = workCategory.split(" - ")[0];
  console.log(`🎯 Categoría principal extraída: ${mainCategory}`);

  // ✅ MEJORA: Usar el worker explícito en lugar de work.worker
  const specificWorker = workCategory.split(" - ")[1] || worker;
  console.log(`👤 Trabajador específico: ${specificWorker}`);

  // ✅ NUEVA LÓGICA: Si hay supervisor, podemos agregar información adicional
  if (supervisor) {
    console.log(`👨‍💼 Trabajo supervisado - Supervisor: ${supervisor}`);
  }

  switch (mainCategory) {
    case "open":
    case "spr":
      // Eliminación completa del trabajo
      updateQuery = {
        $unset: {
          [`${path}.${mainCategory}.${specificWorker}`]: "",
        },
      };
      deletionType = "complete_deletion";
      console.log(
        `🗑️  Eliminando completamente trabajo ${mainCategory} de ${specificWorker}`
      );
      break;

    case "notes":
      // Solo eliminar el campo "worker"
      updateQuery = {
        $unset: {
          [`${path}.${mainCategory}.${specificWorker}.worker`]: "",
        },
      };
      deletionType = "worker_only_deletion";
      console.log(
        `👤 Eliminando solo campo worker de notes para ${specificWorker}`
      );
      break;

    case "bill":
      // Lógica especial para bill
      if (documentInfo.we_do_the_bill) {
        // Solo eliminar campo worker
        updateQuery = {
          $unset: {
            [`${path}.${mainCategory}.bill.worker`]: "",
          },
        };
        deletionType = "worker_only_deletion";
        console.log(
          "💰 Eliminando solo campo worker de bill (we_do_the_bill = true)"
        );
      } else {
        // Eliminar todo el bill
        updateQuery = {
          $unset: {
            [`${path}.${mainCategory}.bill`]: "",
          },
        };
        deletionType = "complete_deletion";
        console.log(
          "💰 Eliminando completamente bill (we_do_the_bill = false)"
        );
      }
      break;

    case "upload_notes":
      // Lógica especial para upload_notes
      if (documentInfo.upload_to_system) {
        // Solo eliminar campo worker
        updateQuery = {
          $unset: {
            [`${path}.${mainCategory}.upload_notes.worker`]: "",
          },
        };
        deletionType = "worker_only_deletion";
        console.log(
          "📤 Eliminando solo campo worker de upload_notes (upload_to_system = true)"
        );
      } else {
        // Eliminar todo upload_notes
        updateQuery = {
          $unset: {
            [`${path}.${mainCategory}.upload_notes`]: "",
          },
        };
        deletionType = "complete_deletion";
        console.log(
          "📤 Eliminando completamente upload_notes (upload_to_system = false)"
        );
      }
      break;

    default:
      throw new Error(`Categoría de trabajo no reconocida: ${mainCategory}`);
  }

  // ✅ OPCIONAL: Si necesitas hacer algo específico con supervisor
  if (supervisor && deletionType === "complete_deletion") {
    console.log(`📝 Nota: Este trabajo estaba supervisado por ${supervisor}`);
    // Aquí podrías agregar lógica adicional si necesitas registrar algo del supervisor
  }

  // Ejecutar la actualización en la base de datos
  console.log(
    "🚀 Ejecutando query de actualización:",
    JSON.stringify(updateQuery, null, 2)
  );

  const result = await clientsCollection.updateOne(
    { _id: new ObjectId(clientId) },
    updateQuery
  );

  console.log(
    `✅ Eliminación ejecutada: ${deletionType}, modificados: ${result.modifiedCount}`
  );

  return {
    action: "deletion_executed",
    deletionType: deletionType,
    modifiedCount: result.modifiedCount,
    worker: worker, // ✅ Retornar worker explícito
    supervisor: supervisor, // ✅ Retornar supervisor explícito
  };
}

/**
 * Determina el tipo de trabajo específicamente para actualización de cliente
 */
function determineWorkTypeForClient(work) {
  if (work.workType === "Supervisor") {
    return "supervision";
  } else if (work.supervisor) {
    return "supervised";
  } else {
    return "normal";
  }
}
