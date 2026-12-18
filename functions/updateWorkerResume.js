import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const WORKER_RESUME_ID = "68f8270b5d0cc33a05b94552";

// ==================== FUNCIÓN PRINCIPAL ====================
export const updateWorkerResume = async (workerPaymentDoc) => {
  try {
    console.log(
      `📊 Actualizando resumen para trabajador: ${workerPaymentDoc.worker}`
    );

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    const { worker, year, month } = workerPaymentDoc;
    const yearField = `year_${year}`;
    const monthField = `month_${month.padStart(2, "0")}`;

    // Preparar las actualizaciones para el resumen
    const updates = {};
    let hasUpdates = false;

    // Recorrer todos los clientes en el documento de pago del trabajador
    for (const clientName of Object.keys(workerPaymentDoc)) {
      // Saltar campos que no son clientes
      if (
        [
          "_id",
          "worker",
          "year",
          "month",
          "paid",
          "created_at",
          "updated_at",
          "bonus",
        ].includes(clientName)
      ) {
        continue;
      }

      const clientData = workerPaymentDoc[clientName];

      // Recorrer todos los documentos del cliente
      for (const documentName of Object.keys(clientData)) {
        const documentData = clientData[documentName];
        let totalUnitsForPay = 0;

        // Calcular la suma de unidades para este documento
        for (const workType of Object.keys(documentData)) {
          const workData = documentData[workType];

          if (workType === "bill" || workType === "upload_notes") {
            // ✅ CORRECCIÓN: Para tipos con doble anidamiento
            const innerData = workData[workType]; // workData.upload_notes.upload_notes
            if (innerData && innerData.units) {
              totalUnitsForPay += innerData.units;
              console.log(`📝 ${workType} - Unidades: ${innerData.units}`);
            }
          } else if (["notes", "open", "spr"].includes(workType)) {
            // Para tipos con múltiples workers (notes, open, spr)
            for (const workerKey of Object.keys(workData)) {
              const workerWork = workData[workerKey];
              if (workerWork.units) {
                totalUnitsForPay += workerWork.units;
                console.log(
                  `📝 ${workType}.${workerKey} - Unidades: ${workerWork.units}`
                );
              }
            }
          }
        }

        // Solo agregar al resumen si hay unidades
        if (totalUnitsForPay > 0) {
          const path = `${yearField}.${monthField}.${worker}.${clientName}.${documentName}`;
          updates[`${path}.total_units_for_pay`] = totalUnitsForPay;
          hasUpdates = true;

          console.log(
            `📝 Resumen Trabajador: ${worker} -> ${clientName}.${documentName}: ${totalUnitsForPay} unidades`
          );
        }
      }
    }

    // ==================== ACTUALIZACIÓN DEL BONUS ====================
    const bonusValue = workerPaymentDoc.bonus || 0;
    const bonusPath = `${yearField}.${monthField}.${worker}.bonus`;
    updates[bonusPath] = bonusValue;
    hasUpdates = true;

    console.log(`💰 Bonus actualizado para ${worker}: ${bonusValue} unidades`);

    // Si no hay actualizaciones, salir
    if (!hasUpdates) {
      console.log(
        "ℹ️ No hay unidades para actualizar en el resumen del trabajador"
      );
      return { success: true, message: "No hay unidades para actualizar" };
    }

    // Aplicar la actualización
    const result = await resumesCollection.updateOne(
      { _id: new ObjectId(WORKER_RESUME_ID) },
      {
        $set: updates,
        $currentDate: { updated_at: true },
      },
      { upsert: true }
    );

    console.log(
      `✅ Resumen de trabajador actualizado: ${JSON.stringify(result)}`
    );

    return {
      success: true,
      modifiedCount: result.modifiedCount,
      upsertedCount: result.upsertedCount,
      worker: worker,
      year: year,
      month: month,
      bonus: bonusValue,
    };
  } catch (error) {
    console.error("❌ Error en updateWorkerResume:", error);
    throw error;
  }
};

// ==================== FUNCIÓN PARA OBTENER RESUMEN ACTUAL ====================
export const getWorkerResume = async () => {
  try {
    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    return await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });
  } catch (error) {
    console.error("❌ Error obteniendo resumen de trabajadores:", error);
    throw error;
  }
};
