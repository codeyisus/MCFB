import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const WORKER_RESUME_ID = "68f8270b5d0cc33a05b94552";

// ==================== FUNCIÓN PRINCIPAL SIMPLIFICADA ====================
export const updateWorkerResumeOnDelete = async (
  worker,
  clientName,
  docName,
  month,
  year,
  workType, // 👈 Ya ni lo necesitamos realmente, pero lo mantenemos por compatibilidad
  workerPaymentId,
  supervisorPaymentId
) => {
  try {
    console.log(workerPaymentId, "y", supervisorPaymentId);
    console.log(`🔧 Actualizando Worker Resume`);
    console.log(
      `👤 Worker: ${worker}, 🏢 Client: ${clientName}, 📄 Document: ${docName}`
    );
    console.log(
      `🆔 IDs - Worker: ${workerPaymentId}, Supervisor: ${supervisorPaymentId}`
    );

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");
    const paymentsCollection = database.collection("Workers_Payments");

    const yearField = `year_${year}`;
    const monthField = `month_${month}`;

    // ✅ SIMPLIFICACIÓN RADICAL: Solo 2 operaciones posibles
    const results = [];

    // 1. ACTUALIZAR TRABAJADOR (siempre)
    if (workerPaymentId) {
      const workerResult = await updateResumeFromPaymentId(
        resumesCollection,
        paymentsCollection,
        workerPaymentId,
        clientName,
        docName,
        yearField,
        monthField
      );
      results.push(workerResult);
    }

    // 2. ACTUALIZAR SUPERVISOR (si existe)
    if (supervisorPaymentId) {
      const supervisorResult = await updateResumeFromPaymentId(
        resumesCollection,
        paymentsCollection,
        supervisorPaymentId,
        clientName,
        docName,
        yearField,
        monthField
      );
      results.push(supervisorResult);
    }

    return {
      success: results.some((r) => r.success),
      action: "resumes_updated",
      details: results,
      workerUpdated: results[0]?.success || false,
      supervisorUpdated: results[1]?.success || false,
    };
  } catch (error) {
    console.error("❌ Error en updateWorkerResumeOnDelete:", error);
    throw error;
  }
};

// ==================== ÚNICA FUNCIÓN NECESARIA ====================
const updateResumeFromPaymentId = async (
  resumesCollection,
  paymentsCollection,
  paymentId,
  clientName,
  docName,
  yearField,
  monthField
) => {
  try {
    console.log(`🔍 Procesando acta: ${paymentId}`);

    // 1. Obtener acta actual
    const paymentDoc = await paymentsCollection.findOne({
      _id: new ObjectId(paymentId),
    });

    if (!paymentDoc) {
      console.log("📭 Acta no encontrada, eliminando del resumen");
      return await deleteFromResume(
        resumesCollection,
        paymentId, // Solo para logging
        clientName,
        docName,
        yearField,
        monthField
      );
    }

    const workerName = paymentDoc.worker;
    console.log(`👤 Procesando trabajador: ${workerName}`);

    // 2. Calcular unidades actuales para este documento
    const currentUnits = calculateCurrentUnitsForDocument(
      paymentDoc,
      clientName,
      docName
    );
    const currentBonus = paymentDoc.bonus || 0;

    console.log(
      `🔢 ${workerName} - Unidades: ${currentUnits}, Bonus: ${currentBonus}`
    );

    const documentPath = `${yearField}.${monthField}.${workerName}.${clientName}.${docName}`;

    if (currentUnits > 0) {
      // 3. Actualizar resumen con datos actuales
      const result = await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $set: {
            [`${documentPath}.total_units_for_pay`]: currentUnits,
            [`${yearField}.${monthField}.${workerName}.bonus`]: currentBonus,
            [`${documentPath}.last_updated`]: new Date(),
          },
          $currentDate: { updated_at: true },
        }
      );

      console.log(`✅ ${workerName} actualizado en resumen`);
      return {
        success: result.modifiedCount > 0,
        worker: workerName,
        action: "updated",
        units: currentUnits,
        bonus: currentBonus,
        modifiedCount: result.modifiedCount,
      };
    } else {
      // 4. Eliminar si no hay unidades
      console.log(`📭 ${workerName} sin unidades, eliminando del resumen`);
      return await deleteFromResume(
        resumesCollection,
        workerName,
        clientName,
        docName,
        yearField,
        monthField
      );
    }
  } catch (error) {
    console.error("❌ Error en updateResumeFromPaymentId:", error);
    return {
      success: false,
      worker: "unknown",
      action: "error",
      error: error.message,
    };
  }
};

// ==================== FUNCIÓN DE ELIMINACIÓN ====================
const deleteFromResume = async (
  resumesCollection,
  workerName,
  clientName,
  docName,
  yearField,
  monthField
) => {
  const documentPath = `${yearField}.${monthField}.${workerName}.${clientName}.${docName}`;

  const result = await resumesCollection.updateOne(
    { _id: new ObjectId(WORKER_RESUME_ID) },
    {
      $unset: { [documentPath]: "" },
      $currentDate: { updated_at: true },
    }
  );

  if (result.modifiedCount > 0) {
    await cleanupWorkerResumeStructures(
      resumesCollection,
      workerName,
      clientName,
      monthField,
      yearField
    );
  }

  console.log(`🗑️ ${workerName} eliminado del resumen`);
  return {
    success: result.modifiedCount > 0,
    worker: workerName,
    action: "deleted",
    modifiedCount: result.modifiedCount,
  };
};

// ==================== FUNCIONES MANTENIDAS (sin cambios) ====================

/**
 * Calcula unidades actuales para un documento
 */
const calculateCurrentUnitsForDocument = (paymentDoc, clientName, docName) => {
  try {
    const documentData = paymentDoc[clientName]?.[docName];
    if (!documentData) return 0;

    let totalUnits = 0;

    for (const workType of Object.keys(documentData)) {
      const workData = documentData[workType];

      if (workType === "bill" || workType === "upload_notes") {
        const innerData = workData[workType];
        if (innerData?.units) totalUnits += innerData.units;
      } else {
        for (const workerKey of Object.keys(workData)) {
          const workerWork = workData[workerKey];
          if (workerWork?.units) totalUnits += workerWork.units;
        }
      }
    }

    return totalUnits;
  } catch (error) {
    console.error("❌ Error calculando unidades:", error);
    return 0;
  }
};

/**
 * Limpieza de estructuras vacías
 */
const cleanupWorkerResumeStructures = async (
  resumesCollection,
  worker,
  clientName,
  monthField,
  yearField
) => {
  try {
    const updatedResume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });
    if (!updatedResume) return;

    // Limpiar cliente vacío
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
      console.log(`🧹 Cliente vacío eliminado: ${clientName}`);
    }

    // Limpiar trabajador vacío
    const workerData = updatedResume[yearField]?.[monthField]?.[worker];
    if (workerData && Object.keys(workerData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: { [`${yearField}.${monthField}.${worker}`]: "" },
          $currentDate: { updated_at: true },
        }
      );
      console.log(`🧹 Trabajador vacío eliminado: ${worker}`);
    }

    // Limpiar mes vacío
    const monthData = updatedResume[yearField]?.[monthField];
    if (monthData && Object.keys(monthData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: { [`${yearField}.${monthField}`]: "" },
          $currentDate: { updated_at: true },
        }
      );
      console.log(`🧹 Mes vacío eliminado: ${monthField}`);
    }

    // Limpiar año vacío
    const yearData = updatedResume[yearField];
    if (yearData && Object.keys(yearData).length === 0) {
      await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: { [yearField]: "" },
          $currentDate: { updated_at: true },
        }
      );
      console.log(`🧹 Año vacío eliminado: ${yearField}`);
    }
  } catch (error) {
    console.error("❌ Error en cleanupWorkerResumeStructures:", error);
  }
};
