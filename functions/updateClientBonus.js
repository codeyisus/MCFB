import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js";

export async function updateClientBonus(req, res) {
  try {
    const { bonusData } = req.body;

    console.log(
      "📥 Datos recibidos en updateClientBonus:",
      JSON.stringify(bonusData, null, 2)
    );

    if (!bonusData) {
      return res.status(400).json({
        success: false,
        message: "bonusData es requerido en el body",
      });
    }

    const { clientId, clientName, bonus, motive, year, month, date } =
      bonusData;

    // Validaciones básicas
    if (!clientId && !clientName) {
      return res.status(400).json({
        success: false,
        message: "Se requiere clientId o clientName",
      });
    }

    if (bonus === undefined || bonus === null) {
      return res.status(400).json({
        success: false,
        message: "El monto del bonus/descuento es requerido",
      });
    }

    if (!year || !month) {
      return res.status(400).json({
        success: false,
        message: "Year y month son requeridos",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");

    // Buscar el cliente por ID o nombre
    let query = {};
    if (clientId) {
      query._id = new ObjectId(clientId);
    } else {
      query.name = clientName;
    }

    const existingClient = await clientsCollection.findOne(query);

    if (!existingClient) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    // Determinar tipo de operación
    const operationType = bonus >= 0 ? "Bono" : "Descuento";

    console.log(
      `💰 Aplicando ${operationType} a cliente ${existingClient.name}: ${bonus}u (${year}-${month})`
    );

    // Construir las claves para la estructura año/mes
    const yearKey = `year_${year}`;
    const monthKey = `month_${month}`;
    const bonusKey = `${yearKey}.${monthKey}.bonus`;

    // ✅ Obtener bonus actual como OBJETO completo
    const currentBonusObj = existingClient[yearKey]?.[monthKey]?.bonus || {
      units: 0,
      debt: 0,
      paid: 0,
      state: "unpaid",
      list: [],
    };

    const currentBonus = currentBonusObj.units || 0;
    const newBonus = currentBonus + bonus;

    // ✅ Obtener la lista actual de historial
    let currentList = currentBonusObj.list || [];

    console.log(`💰 Bonus actual: ${currentBonus}u + ${bonus}u = ${newBonus}u`);
    console.log(`📋 Historial actual tiene ${currentList.length} registros`);

    // ✅ CREAR NUEVO REGISTRO PARA EL HISTORIAL
    const newBonusRecord = {
      date: date || new Date().toISOString(),
      amount: bonus,
      motive: motive || `Ajuste ${operationType.toLowerCase()}`,
    };

    console.log(`📝 Nuevo registro histórico:`, newBonusRecord);

    // ✅ ACTUALIZAR EL OBJETO BONUS COMPLETO
    const updatedBonusObj = {
      units: newBonus,
      debt: currentBonusObj.debt || 0,
      paid: currentBonusObj.paid || 0,
      state: currentBonusObj.state || "unpaid",
      list: [...currentList, newBonusRecord],
    };

    console.log(`📊 Objeto bonus actualizado:`, {
      units: updatedBonusObj.units,
      listCount: updatedBonusObj.list.length,
    });

    // ✅ VERIFICAR SI HAY TRABAJOS EN EL MES
    const monthData = existingClient[yearKey]?.[monthKey];
    const hasWorkData =
      monthData?.doit_work && Object.keys(monthData.doit_work).length > 0;

    console.log(
      `📊 Verificando trabajos en ${year}-${month}:`,
      hasWorkData ? "SÍ hay trabajos" : "NO hay trabajos"
    );

    const shouldCleanMonth = newBonus === 0 && !hasWorkData;

    console.log(
      `🔍 Decisión de limpieza: ${shouldCleanMonth ? "LIMPIAR" : "MANTENER"}`
    );

    // ✅ GUARDAR EL HISTORIAL ANTES DE CUALQUIER LIMPIEZA
    let savedHistory = null;
    if (shouldCleanMonth && updatedBonusObj.list.length > 0) {
      console.log(`💾 Preservando historial antes de limpieza...`);
      savedHistory = {
        month: month,
        year: year,
        list: updatedBonusObj.list,
        lastUpdated: new Date().toISOString(),
      };
    }

    // ✅ 1. PRIMERO: ACTUALIZAR EL BONO EN LA BASE DE DATOS
    console.log(`📝 Actualizando bonus en la base de datos...`);

    // Preparar la operación de actualización
    let updateOperation = {
      $set: {
        [bonusKey]: updatedBonusObj,
        updated_at: new Date(),
        need_recalculate: true,
      },
    };

    // Si vamos a limpiar el mes, mover el historial a otro lugar
    if (shouldCleanMonth && savedHistory) {
      console.log(`📦 Moviendo historial a bonus_history...`);

      // Agregar el historial al campo bonus_history (crearlo si no existe)
      const historyKey = `bonus_history`;
      updateOperation.$push = {
        [historyKey]: savedHistory,
      };
    }

    const updateResult = await clientsCollection.updateOne(
      query,
      updateOperation
    );

    if (updateResult.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: "No se pudo actualizar el cliente",
      });
    }

    console.log(`✅ Bonus actualizado exitosamente`);
    console.log(
      `📋 Nuevo historial tiene ${updatedBonusObj.list.length} registros`
    );

    // ✅ 2. SEGUNDO: EJECUTAR calculateWorkPayments (SIEMPRE)
    let paymentResult = null;
    try {
      console.log(
        `🔄 Ejecutando calculateWorkPayments con el NUEVO bonus de ${newBonus}u...`
      );

      const targetClientId = clientId || existingClient._id.toString();

      paymentResult = await calculateWorkPayments(targetClientId);

      if (paymentResult.success) {
        console.log(`✅ calculateWorkPayments ejecutado exitosamente`);
        console.log(`💰 Nuevo fondo: ${paymentResult.newFund}u`);
        console.log(
          `📊 Presupuesto total procesado: ${paymentResult.totalBudget}u`
        );
      } else {
        console.warn(
          `⚠️ calculateWorkPayments completado con advertencias:`,
          paymentResult.message
        );
      }
    } catch (paymentError) {
      console.error(`❌ Error en calculateWorkPayments:`, paymentError);
      // Continuamos con la operación aunque falle calculateWorkPayments
    }

    // ✅ 3. TERCERO: LIMPIAR EL MES SI ES NECESARIO (pero preservando el historial)
    let finalCleanupResult = null;
    let monthCleaned = false;

    if (shouldCleanMonth) {
      try {
        console.log(
          `🧹 EJECUTANDO LIMPIEZA CONTROLADA: Limpiando mes ${year}-${month} pero preservando historial`
        );

        // Buscar el cliente actualizado para verificar la estructura actual
        const updatedClient = await clientsCollection.findOne(query);
        const yearData = updatedClient?.[yearKey];
        const hasOtherMonths =
          yearData &&
          Object.keys(yearData).some(
            (key) => key.startsWith("month_") && key !== monthKey
          );

        let cleanupOperation;
        if (hasOtherMonths) {
          // Solo eliminar el mes específico, pero preservar el campo bonus si existe
          cleanupOperation = {
            $unset: {
              [`${yearKey}.${monthKey}`]: "",
            },
          };
        } else {
          // Eliminar el año completo si no tiene otros meses
          cleanupOperation = {
            $unset: {
              [yearKey]: "",
            },
          };
        }

        // Agregar updated_at a la operación de limpieza
        cleanupOperation.$set = {
          updated_at: new Date(),
          need_recalculate: true, // Asegurar que se mantenga la bandera
        };

        finalCleanupResult = await clientsCollection.updateOne(
          query,
          cleanupOperation
        );

        if (finalCleanupResult.modifiedCount > 0) {
          console.log(
            `✅ Limpieza del mes completada exitosamente (historial preservado)`
          );
          monthCleaned = true;
        } else {
          console.log(
            `ℹ️  No se realizaron cambios en la limpieza (posiblemente ya estaba limpio)`
          );
        }
      } catch (cleanupError) {
        console.error(`❌ Error en la limpieza del mes:`, cleanupError);
        // No fallamos la operación principal por error en limpieza
      }
    }

    // ✅ CONSTRUIR RESPUESTA
    const responseData = {
      clientId: existingClient._id,
      clientName: existingClient.name,
      operation: operationType,
      amount: bonus,
      motive: motive || "",
      period: `${year}-${month}`,
      previousBonus: currentBonus,
      newBonus: newBonus,
      monthCleaned: monthCleaned,
      history: {
        newRecord: newBonusRecord,
        totalRecords: updatedBonusObj.list.length,
        preserved: savedHistory !== null,
        storageLocation: savedHistory ? "bonus_history" : "month_bonus_list",
      },
    };

    // Agregar información del recálculo si está disponible
    if (paymentResult) {
      responseData.recalculation = {
        success: paymentResult.success,
        newFund: paymentResult.newFund,
        totalBudget: paymentResult.totalBudget,
        remainingBudget: paymentResult.remainingBudget,
        message: paymentResult.message || "Recálculo ejecutado",
      };
    }

    let successMessage;
    if (monthCleaned) {
      successMessage = savedHistory
        ? `${operationType} aplicado, pagos recalculados, mes limpiado e historial preservado exitosamente`
        : `${operationType} aplicado, pagos recalculados y mes limpiado exitosamente`;
    } else {
      successMessage = `${operationType} aplicado exitosamente y pagos recalculados`;
    }

    return res.status(200).json({
      success: true,
      message: successMessage,
      data: responseData,
    });
  } catch (error) {
    console.error("❌ Error en updateClientBonus:", error);
    return res.status(500).json({
      success: false,
      message: `Error al procesar el bono/descuento: ${error.message}`,
    });
  }
}
