import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const WORKER_RESUME_ID = "68f8270b5d0cc33a05b94552";

// ==================== FUNCIÓN PRINCIPAL ====================
export const deleteDocumentInWorkerResume = async (
  worker,
  clientName,
  documentName,
  month,
  year
) => {
  try {
    console.log(
      `🗑️ Eliminando documento del resumen de trabajador: ${documentName} - Trabajador: ${worker} - Cliente: ${clientName}`
    );

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;
    const documentPath = `${yearField}.${monthField}.${worker}.${clientName}.${documentName}`;

    // Primero, verificar si el resumen existe y tiene la estructura
    const currentResume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });

    if (!currentResume) {
      console.log(
        "ℹ️ No existe el resumen de trabajadores, no hay nada que eliminar"
      );
      return { success: true, message: "Resumen de trabajadores no existe" };
    }

    // Verificar si el documento existe en el resumen
    const documentExists =
      currentResume[yearField]?.[monthField]?.[worker]?.[clientName]?.[
        documentName
      ] !== undefined;

    if (!documentExists) {
      console.log(
        `ℹ️ Documento ${documentName} no encontrado en el resumen del trabajador ${worker}`
      );
      return {
        success: true,
        message: "Documento no encontrado en resumen de trabajador",
      };
    }

    // Eliminar el documento específico del resumen
    const updateResult = await resumesCollection.updateOne(
      { _id: new ObjectId(WORKER_RESUME_ID) },
      {
        $unset: {
          [documentPath]: "",
        },
        $currentDate: { updated_at: true },
      }
    );

    if (updateResult.modifiedCount === 0) {
      console.log(
        `⚠️ No se pudo eliminar el documento ${documentName} del resumen del trabajador ${worker}`
      );
      return {
        success: false,
        message: "No se pudo eliminar del resumen de trabajador",
      };
    }

    console.log(
      `✅ Documento ${documentName} eliminado del resumen del trabajador ${worker}`
    );

    // ✅ LIMPIAR ESTRUCTURAS VACÍAS
    await cleanupWorkerResumeStructures(
      resumesCollection,
      worker,
      clientName,
      monthField,
      yearField
    );

    return {
      success: true,
      modifiedCount: updateResult.modifiedCount,
      worker,
      clientName,
      documentName,
    };
  } catch (error) {
    console.error("❌ Error en deleteDocumentInWorkerResume:", error);
    throw error;
  }
};

// ==================== LIMPIEZA DE ESTRUCTURAS VACÍAS ====================
const cleanupWorkerResumeStructures = async (
  resumesCollection,
  worker,
  clientName,
  monthField,
  yearField
) => {
  try {
    // Obtener el resumen actualizado
    const updatedResume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });

    if (!updatedResume) return;

    // 1. Verificar si el cliente queda vacío para este trabajador
    const clientData =
      updatedResume[yearField]?.[monthField]?.[worker]?.[clientName];
    if (clientData && Object.keys(clientData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}.${worker}.${clientName}`]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(
        `✅ Cliente ${clientName} eliminado del trabajador ${worker} en resumen (vacío)`
      );
    }

    // 2. Verificar si el trabajador queda vacío en el mes
    const workerData = updatedResume[yearField]?.[monthField]?.[worker];
    if (workerData && Object.keys(workerData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}.${worker}`]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(
        `✅ Trabajador ${worker} eliminado del mes ${monthField} en resumen (vacío)`
      );
    }

    // 3. Verificar si el mes queda vacío
    const monthData = updatedResume[yearField]?.[monthField];
    if (monthData && Object.keys(monthData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}`]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(
        `✅ Mes ${monthField} eliminado del resumen de trabajadores (vacío)`
      );
    }

    // 4. Verificar si el año queda vacío
    const yearData = updatedResume[yearField];
    if (yearData && Object.keys(yearData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: {
            [yearField]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(
        `✅ Año ${yearField} eliminado del resumen de trabajadores (vacío)`
      );
    }
  } catch (error) {
    console.error("❌ Error en cleanupWorkerResumeStructures:", error);
    // No relanzamos el error para no afectar la eliminación principal
  }
};

// ==================== FUNCIÓN PARA ELIMINAR TODOS LOS DOCUMENTOS DE UN TRABAJADOR EN UN CLIENTE ====================
export const deleteAllWorkerDocumentsInClient = async (
  worker,
  clientName,
  month,
  year
) => {
  try {
    console.log(
      `🗑️ Eliminando todos los documentos del trabajador ${worker} en el cliente ${clientName}`
    );

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;
    const clientPath = `${yearField}.${monthField}.${worker}.${clientName}`;

    const result = await resumesCollection.updateOne(
      { _id: new ObjectId(WORKER_RESUME_ID) },
      {
        $unset: {
          [clientPath]: "",
        },
        $currentDate: { updated_at: true },
      }
    );

    if (result.modifiedCount > 0) {
      console.log(
        `✅ Todos los documentos del trabajador ${worker} en el cliente ${clientName} eliminados del resumen`
      );

      // Limpiar estructuras vacías
      await cleanupWorkerResumeStructures(
        resumesCollection,
        worker,
        clientName,
        monthField,
        yearField
      );
    }

    return {
      success: result.modifiedCount > 0,
      modifiedCount: result.modifiedCount,
      worker,
      clientName,
    };
  } catch (error) {
    console.error("❌ Error en deleteAllWorkerDocumentsInClient:", error);
    throw error;
  }
};

// ==================== FUNCIÓN PARA VERIFICAR EXISTENCIA ====================
export const checkWorkerDocumentInResume = async (
  worker,
  clientName,
  documentName,
  month,
  year
) => {
  try {
    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;

    const resume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });

    if (!resume) return false;

    return (
      resume[yearField]?.[monthField]?.[worker]?.[clientName]?.[
        documentName
      ] !== undefined
    );
  } catch (error) {
    console.error("❌ Error en checkWorkerDocumentInResume:", error);
    return false;
  }
};
