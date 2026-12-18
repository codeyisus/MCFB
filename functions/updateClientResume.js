import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const CLIENT_RESUME_ID = "68f6c4592a24f787f81e91de";
const WORK_PATH_PREFIXES = {
  YEAR: "year_",
  MONTH: "month_",
};

// ==================== FUNCIÓN PRINCIPAL ====================
export const updateClientResume = async (client) => {
  try {
    console.log(
      "Aqui estan los datos que recibe el resumen",
      client.year_2025?.month_11?.bonus
    );
    console.log(`📊 Actualizando resumen para cliente: ${client.name}`);

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    // Preparar las actualizaciones para el resumen
    const updates = {};
    const unsetFields = {};
    let hasUpdates = false;

    // Recorrer la estructura del cliente para extraer totales
    for (const yearKey of Object.keys(client)) {
      if (!yearKey.startsWith(WORK_PATH_PREFIXES.YEAR)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!monthKey.startsWith(WORK_PATH_PREFIXES.MONTH)) continue;

        const month = year[monthKey];
        const clientBasePath = `${yearKey}.${monthKey}.${client.name}`;
        const bonusPath = `${clientBasePath}.bonus`;

        // ✅ PROCESAR BONOS/DESCUENTOS - INCLUYENDO CUANDO ES 0
        if (month.bonus && typeof month.bonus === "object") {
          const bonus = month.bonus;

          // ✅ Manejar tanto la estructura nueva {units, debt, state} como la legacy
          const bonusUnits = bonus.units !== undefined ? bonus.units : bonus;
          const bonusDebt = bonus.debt !== undefined ? bonus.debt : 0;
          const bonusPaid = bonusUnits - bonusDebt;

          // ✅ SIEMPRE PROCESAR EL BONO, INCLUSO CUANDO ES 0 (para limpiar si es necesario)
          updates[`${bonusPath}.total_debt`] = bonusDebt;
          updates[`${bonusPath}.total_paid`] = bonusPaid;
          updates[`${bonusPath}.total_units`] = bonusUnits;

          hasUpdates = true;

          console.log(
            `💰 Bonus/Descuento: ${bonusPath} -> Units: ${bonusUnits}, Debt: ${bonusDebt}, Paid: ${bonusPaid}`
          );
        } else {
          // ✅ SI NO HAY BONUS EN EL CLIENTE, LIMPIAR DEL RESUMEN
          unsetFields[bonusPath] = "";
          hasUpdates = true;
          console.log(`🧹 Limpiando bonus del resumen: ${bonusPath}`);
        }

        // ✅ PROCESAR TRABAJOS NORMALES (doit_work) - CORREGIDO: siempre dentro de doit_work
        if (month.doit_work && typeof month.doit_work === "object") {
          const works = month.doit_work;

          for (const workKey of Object.keys(works)) {
            const work = works[workKey];
            // ✅ CORRECCIÓN: Los trabajos siempre van dentro de doit_work
            const workPath = `${clientBasePath}.doit_work.${workKey}`;

            // Solo procesar si el documento tiene totales
            if (work.total_units !== undefined) {
              updates[`${workPath}.total_debt`] = work.total_debt || 0;
              updates[`${workPath}.total_paid`] = work.total_paid || 0;
              updates[`${workPath}.total_units`] = work.total_units || 0;

              hasUpdates = true;

              console.log(
                `📝 Trabajo: ${workPath} -> Debt: ${
                  work.total_debt || 0
                }, Pay: ${work.total_paid || 0}, Units: ${
                  work.total_units || 0
                }`
              );
            } else {
              // ✅ SI EL TRABAJO NO TIENE TOTALES, LIMPIAR DEL RESUMEN
              unsetFields[workPath] = "";
              hasUpdates = true;
              console.log(`🧹 Limpiando trabajo del resumen: ${workPath}`);
            }
          }
        }

        // ✅ LIMPIAR ESTRUCTURAS DUPLICADAS (trabajos fuera de doit_work)
        // Buscar y limpiar cualquier trabajo que esté directamente en el nivel del cliente
        const clientResume = await getClientResume();
        if (clientResume && clientResume[yearKey]?.[monthKey]?.[client.name]) {
          const clientData = clientResume[yearKey][monthKey][client.name];

          for (const key of Object.keys(clientData)) {
            // Si es un trabajo (no es 'doit_work' ni 'bonus') y parece ser un documento
            if (key !== "doit_work" && key !== "bonus" && key.includes("-")) {
              unsetFields[`${clientBasePath}.${key}`] = "";
              hasUpdates = true;
              console.log(
                `🧹 Limpiando estructura duplicada: ${clientBasePath}.${key}`
              );
            }
          }
        }
      }
    }

    // Si no hay actualizaciones, salir
    if (!hasUpdates) {
      console.log("ℹ️ No hay datos para actualizar en el resumen");
      return { success: true, message: "No hay datos para actualizar" };
    }

    // ✅ PREPARAR OPERACIÓN COMPLETA (SET + UNSET)
    const updateOperation = {
      $set: {
        ...updates,
        updated_at: new Date(),
      },
    };

    // ✅ AGREGAR UNSET SI HAY CAMPOS PARA LIMPIAR
    if (Object.keys(unsetFields).length > 0) {
      updateOperation.$unset = unsetFields;
    }

    // Aplicar la actualización
    const result = await resumesCollection.updateOne(
      { _id: new ObjectId(CLIENT_RESUME_ID) },
      updateOperation,
      { upsert: true }
    );

    console.log(`✅ Resumen actualizado: ${JSON.stringify(result)}`);

    return {
      success: true,
      modifiedCount: result.modifiedCount,
      upsertedCount: result.upsertedCount,
      clientName: client.name,
      clientId: client._id,
    };
  } catch (error) {
    console.error("❌ Error en updateClientResume:", error);
    throw error;
  }
};

// ==================== FUNCIÓN PARA OBTENER RESUMEN ACTUAL ====================
export const getClientResume = async () => {
  try {
    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    return await resumesCollection.findOne({
      _id: new ObjectId(CLIENT_RESUME_ID),
    });
  } catch (error) {
    console.error("❌ Error obteniendo resumen:", error);
    throw error;
  }
};
