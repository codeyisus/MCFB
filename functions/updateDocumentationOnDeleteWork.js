import { getDatabase } from "../configs/mongo-config.mjs";
import { cleanWhiteSpaces } from "./cleanWhiteSpaces.js";

/**
 * Actualiza el registro en Documentation cuando se elimina un trabajo
 */
export async function updateDocumentationOnDeleteWork({
  docName,
  category,
  workType,
  supervisor,
  worker,
  type,
}) {
  try {
    console.log("📋 Actualizando Documentation por eliminación");
    console.log("📄 Documento:", docName);
    console.log("🔧 Tipo de trabajo:", workType);
    console.log("📂 Categoría recibida:", category);

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");

    // Buscar el documento en Documentation
    const document = await documentationCollection.findOne({ name: docName });
    if (!document) {
      console.log("❌ Documento no encontrado en Documentation");
      return { success: false, message: "Documento no encontrado" };
    }

    // Parsear la categoría y determinar si es bill/upload_notes
    const { workCategory, subClientName, isDirectAssignment } =
      parseWorkCategory(category);

    console.log("📊 Categoría procesada:", {
      workCategory,
      subClientName,
      isDirectAssignment,
    });
    console.log("👤 Worker:", worker);
    console.log("👑 Supervisor:", supervisor);

    // Determinar qué campos limpiar según el tipo de trabajo
    const updateResult = await executeDocumentationUpdate({
      documentationCollection,
      docName,
      documentId: document._id,
      workCategory,
      subClientName,
      workType,
      worker,
      supervisor,
      isDirectAssignment,
    });

    console.log("✅ Documentation actualizado y limpiado exitosamente");
    return updateResult;
  } catch (error) {
    console.error("❌ Error actualizando Documentation:", error.message);
    throw error;
  }
}

/**
 * Ejecuta la actualización en Documentation según el tipo de trabajo
 */
async function executeDocumentationUpdate({
  documentationCollection,
  docName,
  documentId,
  workCategory,
  subClientName,
  workType,
  worker,
  supervisor,
  isDirectAssignment,
}) {
  let updateQuery = {};
  let updateDescription = "";
  let cleanupPath = "";

  // ✅ CORRECCIÓN: Manejar bill y upload_notes (sin subclientes)
  if (isDirectAssignment) {
    console.log("🎯 Caso: Bill/Upload_notes - Asignación directa");

    // Para bill y upload_notes, trabajamos directamente en workCategory
    const basePath = `workers.${workCategory}`;
    cleanupPath = basePath;

    switch (workType) {
      case "Supervisor":
        console.log("👑 Limpiando solo supervisor de", workCategory);
        updateQuery = {
          $unset: {
            [`${basePath}.supervisor`]: "",
          },
        };
        updateDescription = `supervisor de ${workCategory}`;
        break;

      case "Supervisado":
        console.log("👥 Limpiando worker y supervisor de", workCategory);
        updateQuery = {
          $unset: {
            [`${basePath}.worker`]: "",
            [`${basePath}.supervisor`]: "",
          },
        };
        updateDescription = `worker y supervisor de ${workCategory}`;
        break;

      default:
        console.log("👤 Limpiando worker completo de", workCategory);
        updateQuery = {
          $unset: {
            [basePath]: "",
          },
        };
        updateDescription = `worker completo de ${workCategory}`;
        break;
    }
  } else {
    // ✅ Caso normal: notes, open, spr (con subclientes)
    console.log("📝 Caso: Notes/Open/SPR - Con subclientes");

    const basePath = `workers.${workCategory}.${subClientName}`;
    cleanupPath = `workers.${workCategory}`;

    switch (workType) {
      case "Supervisor":
        console.log("👑 Caso: Supervisión - Limpiando supervisor");
        updateQuery = {
          $unset: {
            [`${basePath}.supervisor`]: "",
          },
        };
        updateDescription = "supervisor";
        break;

      case "Supervisado":
        console.log(
          "👥 Caso: Trabajo supervisado - Limpiando worker y supervisor"
        );
        updateQuery = {
          $unset: {
            [`${basePath}.worker`]: "",
            [`${basePath}.supervisor`]: "",
          },
        };
        updateDescription = "worker y supervisor";
        break;

      default:
        console.log("👤 Caso: Trabajo normal - Limpiando worker");
        updateQuery = {
          $unset: {
            [basePath]: "",
          },
        };
        updateDescription = "worker";
        break;
    }
  }

  console.log("🔧 Query a ejecutar:", JSON.stringify(updateQuery, null, 2));
  console.log("🧹 Ruta para limpieza:", cleanupPath);

  // Ejecutar la actualización
  const result = await documentationCollection.updateOne(
    { _id: documentId },
    {
      ...updateQuery,
      $currentDate: { updated_at: true },
    }
  );

  console.log(`✅ Se limpió: ${updateDescription}`);
  console.log(`✅ En documento: ${docName}`);
  console.log(
    `📊 Resultado: ${result.modifiedCount} documento(s) modificado(s)`
  );

  // Limpiar campos vacíos restantes
  console.log("🧹 Llamando a cleanWhiteSpaces para limpieza final");
  const cleanupResult = await cleanWhiteSpaces(
    documentationCollection,
    documentId,
    cleanupPath
  );

  return {
    success: true,
    fieldsCleared: updateDescription,
    modifiedCount: result.modifiedCount,
    cleanup: cleanupResult,
    isDirectAssignment,
  };
}

/**
 * Parsea la categoría del trabajo y detecta bill/upload_notes
 */
function parseWorkCategory(category) {
  console.log("🔍 Parseando categoría:", category);

  // ✅ DETECTAR bill y upload_notes (no tienen subclientes)
  if (category === "bill" || category === "upload_notes") {
    console.log("🎯 Detectado trabajo sin subcliente:", category);
    return {
      workCategory: category,
      subClientName: null,
      isDirectAssignment: true,
    };
  }

  // ✅ Caso normal: "workType - subClient"
  const parts = category.split(" - ");
  if (parts.length === 2) {
    return {
      workCategory: parts[0],
      subClientName: parts[1],
      isDirectAssignment: false,
    };
  }

  // ✅ Caso con más de un guión (subcliente con guión en el nombre)
  if (parts.length > 2) {
    const workCategory = parts[0];
    const subClientName = parts.slice(1).join(" - ");
    return {
      workCategory,
      subClientName,
      isDirectAssignment: false,
    };
  }

  // ❌ Categoría no reconocida
  console.warn("⚠️ Categoría no reconocida:", category);
  return {
    workCategory: category,
    subClientName: null,
    isDirectAssignment: false,
  };
}
