import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const CLIENT_RESUME_ID = "68f6c4592a24f787f81e91de";

// ==================== FUNCIÓN PRINCIPAL ====================
export const deleteDocumentInClientResume = async (
  clientName,
  documentName,
  month,
  year
) => {
  try {
    console.log(
      `🗑️ Eliminando documento del resumen: ${documentName} - Cliente: ${clientName}`
    );

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;
    const documentPath = `${yearField}.${monthField}.${clientName}.${documentName}`;

    // Primero, verificar si el resumen existe y tiene la estructura
    const currentResume = await resumesCollection.findOne({
      _id: new ObjectId(CLIENT_RESUME_ID),
    });

    if (!currentResume) {
      console.log("ℹ️ No existe el resumen, no hay nada que eliminar");
      return { success: true, message: "Resumen no existe" };
    }

    // Verificar si el documento existe en el resumen
    const documentExists =
      currentResume[yearField]?.[monthField]?.[clientName]?.[documentName] !==
      undefined;

    if (!documentExists) {
      console.log(`ℹ️ Documento ${documentName} no encontrado en el resumen`);
      return { success: true, message: "Documento no encontrado en resumen" };
    }

    // Eliminar el documento específico del resumen
    const updateResult = await resumesCollection.updateOne(
      { _id: new ObjectId(CLIENT_RESUME_ID) },
      {
        $unset: {
          [documentPath]: "",
        },
        $currentDate: { updated_at: true },
      }
    );

    if (updateResult.modifiedCount === 0) {
      console.log(
        `⚠️ No se pudo eliminar el documento ${documentName} del resumen`
      );
      return {
        success: false,
        message: "No se pudo eliminar del resumen",
      };
    }

    console.log(`✅ Documento ${documentName} eliminado del resumen`);

    // ✅ LIMPIAR ESTRUCTURAS VACÍAS
    await cleanupEmptyStructures(
      resumesCollection,
      clientName,
      monthField,
      yearField
    );

    return {
      success: true,
      modifiedCount: updateResult.modifiedCount,
      clientName,
      documentName,
    };
  } catch (error) {
    console.error("❌ Error en deleteDocumentInClientResume:", error);
    throw error;
  }
};

// ==================== LIMPIEZA DE ESTRUCTURAS VACÍAS ====================
const cleanupEmptyStructures = async (
  resumesCollection,
  clientName,
  monthField,
  yearField
) => {
  try {
    // Obtener el resumen actualizado
    const updatedResume = await resumesCollection.findOne({
      _id: new ObjectId(CLIENT_RESUME_ID),
    });

    if (!updatedResume) return;

    // 1. Verificar si el cliente queda vacío en el mes
    const clientInMonth = updatedResume[yearField]?.[monthField]?.[clientName];
    if (clientInMonth && Object.keys(clientInMonth).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(CLIENT_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}.${clientName}`]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(
        `✅ Cliente ${clientName} eliminado del mes ${monthField} en resumen (vacío)`
      );
    }

    // 2. Verificar si el mes queda vacío
    const monthData = updatedResume[yearField]?.[monthField];
    if (monthData && Object.keys(monthData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(CLIENT_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}`]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(`✅ Mes ${monthField} eliminado del resumen (vacío)`);
    }

    // 3. Verificar si el año queda vacío
    const yearData = updatedResume[yearField];
    if (yearData && Object.keys(yearData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(CLIENT_RESUME_ID) },
        {
          $unset: {
            [yearField]: "",
          },
          $currentDate: { updated_at: true },
        }
      );
      console.log(`✅ Año ${yearField} eliminado del resumen (vacío)`);
    }
  } catch (error) {
    console.error("❌ Error en cleanupEmptyStructures:", error);
    // No relanzamos el error para no afectar la eliminación principal
  }
};

// ==================== FUNCIÓN PARA VERIFICAR EXISTENCIA ====================
export const checkDocumentInResume = async (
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
      _id: new ObjectId(CLIENT_RESUME_ID),
    });

    if (!resume) return false;

    return (
      resume[yearField]?.[monthField]?.[clientName]?.[documentName] !==
      undefined
    );
  } catch (error) {
    console.error("❌ Error en checkDocumentInResume:", error);
    return false;
  }
};
