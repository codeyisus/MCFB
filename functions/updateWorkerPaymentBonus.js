import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { updateWorkerResume } from "./updateWorkerResume.js";
import { updateWorkerResumeOnBonus0 } from "./updateWorkerResumeOnBonus0.js";

export async function updateWorkerPaymentBonus(req, res) {
  try {
    const { bonusData } = req.body;

    console.log(
      "📥 Datos recibidos en updateWorkerPaymentBonus:",
      JSON.stringify(bonusData, null, 2)
    );

    if (!bonusData) {
      return res.status(400).json({
        success: false,
        message: "bonusData es requerido en el body",
      });
    }

    const { paymentId, bonus, motive, worker, year, month, date } = bonusData;

    // ✅ VALIDACIÓN COMPLETA CON date OBLIGATORIO
    if (!paymentId || bonus === undefined || !worker || !date) {
      return res.status(400).json({
        success: false,
        message:
          "Datos incompletos: paymentId, bonus, worker y date son requeridos",
      });
    }

    // ✅ VALIDAR QUE date SEA UNA FECHA VÁLIDA
    const parsedDate = new Date(date);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "El campo date debe ser una fecha válida",
      });
    }

    const database = await getDatabase();
    const paymentsCollection = database.collection("Workers_Payments");

    const existingPayment = await paymentsCollection.findOne({
      _id: new ObjectId(paymentId),
    });

    if (!existingPayment) {
      return res.status(404).json({
        success: false,
        message: "Pago no encontrado",
      });
    }

    // ✅ Obtener bonus actual y bonus_list actual
    const currentBonus = existingPayment.bonus || 0;
    const currentBonusList = existingPayment.bonus_list || [];
    const newBonus = currentBonus + bonus;

    // ✅ Crear nuevo registro para bonus_list
    const newBonusRecord = {
      date: parsedDate.toISOString(), // ✅ Usar fecha validada
      amount: bonus, // Mantiene signo (positivo/negativo)
      motive: motive || `Ajuste ${bonus >= 0 ? "bono" : "descuento"}`,
    };

    const updatedBonusList = [...currentBonusList, newBonusRecord];

    const operationType = bonus >= 0 ? "Bono" : "Descuento";

    console.log(
      `💰 Actualizando bono: ${currentBonus} + ${bonus} = ${newBonus}`
    );
    console.log(`📋 Nuevo registro en bonus_list:`, newBonusRecord);
    console.log(`📅 Fecha del ajuste: ${parsedDate.toISOString()}`);

    // ✅ PRIMERO: Actualizar el bonus Y bonus_list
    const updateResult = await paymentsCollection.updateOne(
      { _id: new ObjectId(paymentId) },
      {
        $set: {
          bonus: newBonus,
          bonus_list: updatedBonusList, // ✅ NUEVO CAMPO
        },
        $currentDate: { updated_at: true },
      }
    );

    if (updateResult.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: "No se pudo actualizar el pago del trabajador",
      });
    }

    console.log(`✅ Bonus y bonus_list actualizados exitosamente`);

    // ✅ SEGUNDO: Si el nuevo bonus es 0, verificar si el pago está vacío
    let paymentDeleted = false;

    if (newBonus === 0) {
      const emptyPaymentResult = await deleteEmptyPayment(
        paymentsCollection,
        paymentId
      );
      paymentDeleted = emptyPaymentResult?.deleted || false;
    }

    // ✅ TERCERO: Llamar a las funciones de actualización de resumen
    try {
      if (paymentDeleted) {
        console.log(
          "🔄 Llamando a updateWorkerResumeOnBonus0 - pago eliminado"
        );

        const cleanupResult = await updateWorkerResumeOnBonus0(
          existingPayment,
          worker,
          year,
          month
        );

        if (cleanupResult.success) {
          console.log(
            `✅ updateWorkerResumeOnBonus0 completado: ${cleanupResult.cleanedDocuments} documentos limpiados`
          );
        } else {
          console.warn(
            `⚠️ updateWorkerResumeOnBonus0 completado con errores:`,
            cleanupResult.errors
          );
        }
      } else {
        console.log("🔄 Llamando a updateWorkerResume - pago actualizado");

        const updatedPayment = await paymentsCollection.findOne({
          _id: new ObjectId(paymentId),
        });

        if (updatedPayment) {
          await updateWorkerResume(updatedPayment);
          console.log("✅ updateWorkerResume ejecutado exitosamente");
        } else {
          console.log(
            "⚠️ No se pudo obtener el pago actualizado para updateWorkerResume"
          );
        }
      }
    } catch (resumeError) {
      console.error("❌ Error al actualizar el resumen:", resumeError);
      // Continuamos con la operación aunque falle el resumen
    }

    // ✅ CUARTO: Construir respuesta mejorada
    const responseData = {
      previousBonus: currentBonus,
      newBonus: newBonus,
      operation: operationType,
      paymentDeleted: paymentDeleted,
      bonusList: {
        newRecord: newBonusRecord,
        totalRecords: updatedBonusList.length,
        allRecords: updatedBonusList,
      },
    };

    let successMessage = paymentDeleted
      ? `${operationType} actualizado a 0, historial guardado y pago vacío eliminado`
      : `${operationType} aplicado exitosamente e historial actualizado`;

    return res.status(200).json({
      success: true,
      message: successMessage,
      data: responseData,
    });
  } catch (error) {
    console.error("❌ Error en updateWorkerPaymentBonus:", error);
    return res.status(500).json({
      success: false,
      message: `Error al procesar el bono/descuento: ${error.message}`,
    });
  }
}

// ✅ FUNCIÓN COMPARTIDA: Eliminar pago vacío (sin cambios)
async function deleteEmptyPayment(paymentsCollection, paymentId) {
  try {
    console.log(
      "🔍 Verificando si el pago está vacío después de actualizar bonus..."
    );

    const payment = await paymentsCollection.findOne({
      _id: new ObjectId(paymentId),
    });

    if (!payment) {
      console.log("✅ Pago ya fue eliminado");
      return { deleted: true };
    }

    const metadataFields = [
      "_id",
      "worker",
      "year",
      "month",
      "paid",
      "created_at",
      "updated_at",
      "bonus",
      "bonus_list", // ✅ Ahora también considera bonus_list
      "total",
    ];
    const workFields = Object.keys(payment).filter(
      (field) => !metadataFields.includes(field)
    );

    // Verificar si hay datos significativos
    const hasSignificantData =
      workFields.length > 0 || // Tiene campos de trabajo
      payment.paid > 0 || // Tiene pago realizado
      payment.bonus > 0 || // Tiene bonus (pero en este contexto será 0)
      payment.total > 0 || // Tiene total
      (payment.bonus_list && payment.bonus_list.length > 0); // ✅ Tiene historial de bonos

    console.log(`📋 Análisis del pago después de actualizar bonus:
    - Campos de trabajo: ${workFields.length} (${workFields.join(", ")})
    - Paid: ${payment.paid}
    - Bonus: ${payment.bonus}
    - Bonus list registros: ${payment.bonus_list?.length || 0}
    - Total: ${payment.total}
    - Tiene datos significativos: ${hasSignificantData}`);

    if (!hasSignificantData) {
      console.log("🗑️ Eliminando pago vacío...");
      const result = await paymentsCollection.deleteOne({
        _id: new ObjectId(paymentId),
      });

      if (result.deletedCount > 0) {
        console.log("✅ Pago vacío eliminado exitosamente");
        return { deleted: true };
      }
    } else {
      console.log("✅ Pago mantiene datos válidos, no se elimina");
      return { deleted: false };
    }
  } catch (error) {
    console.error("❌ Error al verificar/eliminar pago vacío:", error);
    return { deleted: false };
  }
}
