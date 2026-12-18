import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { updateWorkerResumeOnDelete } from "./updateWorkerResumeOnDelete.js";

// ==================== CONSTANTES ====================
const WORKER_RESUME_ID = "68f8270b5d0cc33a05b94552";

// ==================== FUNCIÓN PRINCIPAL ====================
export async function updateWorkerResumeOnBonus0(
  existingPayment,
  worker,
  year,
  month
) {
  try {
    console.log("🔄 Iniciando actualización de resumen por bono en 0...");
    console.log(`👷 Trabajador: ${worker}, Año: ${year}, Mes: ${month}`);

    if (!existingPayment) {
      console.log("❌ No se proporcionó existingPayment");
      return {
        success: false,
        message: "Se requiere el pago existente para la limpieza",
      };
    }

    // Extraer clientes y documentos del pago existente
    const clientDocuments = extractClientDocumentsFromPayment(existingPayment);

    console.log(
      `📋 Documentos encontrados para limpieza: ${clientDocuments.length}`
    );

    let cleanedDocuments = 0;
    let errors = [];

    if (clientDocuments.length > 0) {
      // Limpiar cada documento individualmente del resumen
      for (const { clientName, documentName } of clientDocuments) {
        try {
          console.log(`🧹 Limpiando documento: ${clientName}.${documentName}`);

          await updateWorkerResumeOnDelete(
            worker,
            clientName,
            documentName,
            month,
            year,
            "", // workType
            "", // subClientName
            0 // unitsRemoved
          );

          cleanedDocuments++;
          console.log(`✅ Documento ${documentName} limpiado exitosamente`);
        } catch (docError) {
          console.error(
            `❌ Error limpiando documento ${documentName}:`,
            docError
          );
          errors.push({
            clientName,
            documentName,
            error: docError.message,
          });
        }
      }
      console.log(`✅ ${cleanedDocuments} documentos limpiados del resumen`);
    } else {
      console.log("ℹ️ No se encontraron documentos específicos para limpiar");

      // Si no hay documentos específicos, hacer una limpieza general del trabajador en ese mes
      try {
        await cleanupEntireWorkerMonth(worker, month, year);
        console.log("✅ Limpieza general del trabajador en el mes completada");
      } catch (generalError) {
        console.error("❌ Error en limpieza general:", generalError);
        errors.push({
          type: "general_cleanup",
          error: generalError.message,
        });
      }
    }

    return {
      success: errors.length === 0,
      cleanedDocuments,
      totalDocuments: clientDocuments.length,
      errors: errors.length > 0 ? errors : undefined,
      worker,
      year,
      month,
    };
  } catch (error) {
    console.error("❌ Error en updateWorkersResumeOnBonus0:", error);
    throw error;
  }
}

// ==================== EXTRACCIÓN DE DOCUMENTOS ====================
function extractClientDocumentsFromPayment(payment) {
  const clientDocuments = [];

  if (!payment) {
    console.log("⚠️ Pago vacío, no se pueden extraer documentos");
    return clientDocuments;
  }

  // Lista de campos metadata que NO son clientes
  const metadataFields = [
    "_id",
    "worker",
    "year",
    "month",
    "paid",
    "created_at",
    "updated_at",
    "bonus",
    "total",
    "paymentDate",
    "paid",
  ];

  console.log("🔍 Analizando estructura del pago para extraer documentos...");

  // Recorrer todas las propiedades del pago para encontrar clientes
  for (const key of Object.keys(payment)) {
    // Ignorar campos metadata y campos que no son objetos
    if (metadataFields.includes(key) || typeof payment[key] !== "object") {
      continue;
    }

    // 'key' es probablemente un clientName
    const clientName = key;
    const clientData = payment[key];

    console.log(`📂 Cliente encontrado: ${clientName}`);

    // Recorrer los documentos de este cliente
    for (const docKey of Object.keys(clientData)) {
      if (typeof clientData[docKey] === "object") {
        // 'docKey' es probablemente un documentName
        clientDocuments.push({
          clientName,
          documentName: docKey,
        });
        console.log(`   📄 Documento: ${docKey}`);
      }
    }
  }

  console.log(`📋 Total de documentos extraídos: ${clientDocuments.length}`);
  return clientDocuments;
}

// ==================== LIMPIEZA GENERAL DEL MES ====================
async function cleanupEntireWorkerMonth(worker, month, year) {
  try {
    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;
    const workerPath = `${yearField}.${monthField}.${worker}`;

    console.log(`🧹 Realizando limpieza general de ${workerPath}`);

    const result = await resumesCollection.updateOne(
      { _id: new ObjectId(WORKER_RESUME_ID) },
      {
        $unset: {
          [workerPath]: "",
        },
        $currentDate: { updated_at: true },
      }
    );

    if (result.modifiedCount > 0) {
      console.log(
        `✅ Trabajador ${worker} eliminado del mes ${monthField} en resumen`
      );

      // Limpiar estructuras vacías padres
      await cleanupParentStructures(resumesCollection, monthField, yearField);
    } else {
      console.log(`ℹ️ No se encontró data para limpiar en ${workerPath}`);
    }

    return {
      success: result.modifiedCount > 0,
      modifiedCount: result.modifiedCount,
    };
  } catch (error) {
    console.error("❌ Error en cleanupEntireWorkerMonth:", error);
    throw error;
  }
}

// ==================== LIMPIEZA DE ESTRUCTURAS PADRES ====================
async function cleanupParentStructures(
  resumesCollection,
  monthField,
  yearField
) {
  try {
    const updatedResume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });

    if (!updatedResume) return;

    // 1. Verificar si el mes queda vacío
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
      console.log(`✅ Mes ${monthField} eliminado del resumen (vacío)`);
    }

    // 2. Verificar si el año queda vacío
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
      console.log(`✅ Año ${yearField} eliminado del resumen (vacío)`);
    }
  } catch (error) {
    console.error("❌ Error en cleanupParentStructures:", error);
  }
}
