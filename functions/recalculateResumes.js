import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ==================== CONSTANTES ====================
const CLIENT_RESUME_ID = "68f6c4592a24f787f81e91de";
const WORKER_RESUME_ID = "68f8270b5d0cc33a05b94552";

// ==================== FUNCIÓN PRINCIPAL QUE EJECUTA TODO ====================
export const recalculateAndFixResumes = async (year, month) => {
  console.log("🔍 Iniciando recálculo completo para:", year, month);
  try {
    const database = await getDatabase();

    console.log(`🔄 EJECUTANDO RECÁLCULO COMPLETO PARA ${year}-${month}`);

    // ✅ 1. PRIMERO: RECALCULAR UNITS EN CLIENTS DESDE CERO
    console.log("🔧 PASO 1: Recalculando total_units en Clients...");
    const unitsResult = await recalculateTotalUnitsFromWork(
      database,
      year,
      month
    );
    console.log("✅ Units recalculados:", unitsResult);

    // ✅ 2. SEGUNDO: RESUMEN DE TRABAJADORES
    console.log("🔧 PASO 2: Recalculando resumen de trabajadores...");
    const workersResult = await recalculateAndFixWorkerResume(
      database,
      year,
      month
    );
    console.log("✅ Resumen trabajadores completado");

    // ✅ 3. TERCERO: RESUMEN DE CLIENTES
    console.log("🔧 PASO 3: Recalculando resumen de clientes...");
    const clientsResult = await recalculateAndFixClientResume(
      database,
      year,
      month
    );
    console.log("✅ Resumen clientes completado:", clientsResult);

    // ✅ RESUMEN FINAL
    const finalResult = {
      year,
      month: month.toString().padStart(2, "0"),
      unitsRecalculation: unitsResult,
      workersResume: workersResult,
      clientsResume: clientsResult,
      timestamp: new Date(),
    };

    console.log("🎯 RECÁLCULO COMPLETADO:", finalResult);
    return finalResult;
  } catch (error) {
    console.error("❌ Error en recalculateAndFixResumes:", error);
    throw error;
  }
};

// ==================== FUNCIÓN CORREGIDA PARA TRABAJADORES ====================
const recalculateAndFixWorkerResume = async (database, year, month) => {
  try {
    console.log(
      `🔧 Recalculando y CORRIGIENDO resumen de TRABAJADORES para ${year}-${month}`
    );

    const workersPaymentsCollection = database.collection("Workers_Payments");
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.toString().padStart(2, "0")}`;

    // ✅ VERIFICAR Y CREAR DOCUMENTO DE RESUMEN SI NO EXISTE
    await ensureResumeDocumentExists(
      resumesCollection,
      WORKER_RESUME_ID,
      "Trabajadores"
    );

    // Obtener el resumen ACTUAL para extraer los bonos existentes
    const currentResume = await resumesCollection.findOne({
      _id: new ObjectId(WORKER_RESUME_ID),
    });

    // ✅ EXTRAER BONOS EXISTENTES del resumen actual
    const existingBonuses = {};
    if (
      currentResume &&
      currentResume[yearField] &&
      currentResume[yearField][monthField]
    ) {
      const monthData = currentResume[yearField][monthField];
      Object.keys(monthData).forEach((workerName) => {
        if (monthData[workerName].bonus !== undefined) {
          existingBonuses[workerName] = monthData[workerName].bonus;
          console.log(
            `💰 Bono existente encontrado para ${workerName}: ${existingBonuses[workerName]} unidades`
          );
        }
      });
    }

    // Obtener TODOS los pagos de trabajadores para el año y mes específicos
    const workerPayments = await workersPaymentsCollection
      .find({ year: year, month: month })
      .toArray();
    console.log(`👷 Procesando ${workerPayments.length} pagos de trabajadores`);

    // ✅ CONTADORES DE CORRECCIONES
    const correctionsMade = {
      paymentsFixed: 0,
      inconsistenciesFound: 0,
      workersUpdated: 0,
      bonusesProcessed: 0,
    };

    // ✅ ESTRUCTURA COMPLETA DEL MES
    const monthResume = {};
    let totalWorkersProcessed = 0;
    let totalUnitsProcessed = 0;
    let totalClientsProcessed = 0;
    let totalBonusProcessed = 0;

    // Agrupar pagos por trabajador
    const paymentsByWorker = {};
    workerPayments.forEach((payment) => {
      const workerName = payment.worker;
      if (!paymentsByWorker[workerName]) {
        paymentsByWorker[workerName] = [];
      }
      paymentsByWorker[workerName].push(payment);
    });

    // Procesar cada trabajador
    for (const [workerName, payments] of Object.entries(paymentsByWorker)) {
      // ✅ INICIALIZAR TRABAJADOR EN RESUMEN
      monthResume[workerName] = {
        clients: {},
        bonus: 0,
        total_units: 0,
        units_from_work: 0,
      };

      // ✅ OBTENER BONO DEL TRABAJADOR (del resumen existente o de los pagos)
      let workerBonus = 0;

      // También verificar si hay bono en los pagos (por si acaso)
      for (const payment of payments) {
        if (payment.bonus && payment.bonus > 0) {
          console.log(
            `💰 Bono encontrado en pago individual para ${workerName}: ${payment.bonus}`
          );
          workerBonus = payment.bonus; // ✅ REEMPLAZAR, NO SUMAR
          break; // Tomar el primer bono encontrado (debería ser único por trabajador)
        }
      }
      if (workerBonus === 0 && existingBonuses[workerName]) {
        workerBonus = existingBonuses[workerName];
        console.log(
          `💰 Usando bono existente del resumen para ${workerName}: ${workerBonus} unidades`
        );
      }
      const workerClients = {};
      let workerUnitsFromWork = 0;
      let workerNeedsUpdate = false;
      const workerUpdates = [];

      // Procesar todos los pagos del trabajador (solo para unidades de trabajo)
      for (const payment of payments) {
        let paymentCorrected = false;
        const paymentUpdates = {};

        // ✅ PROCESAR TRABAJOS POR CLIENTE (EXCLUYENDO BONUS)
        for (const [clientName, clientData] of Object.entries(payment)) {
          // Saltar campos que no son clientes, incluyendo bonus
          if (
            [
              "_id",
              "worker",
              "year",
              "month",
              "paid",
              "created_at",
              "updated_at",
              "bonus", // ← EXCLUIR BONUS DE LOS PAGOS
            ].includes(clientName)
          ) {
            continue;
          }

          if (clientData && typeof clientData === "object") {
            if (!workerClients[clientName]) {
              workerClients[clientName] = {};
            }

            // Procesar cada documento del cliente
            for (const [docName, docData] of Object.entries(clientData)) {
              if (docData && typeof docData === "object") {
                const totalUnits = calculateTotalUnitsFromDocument(docData);

                // ✅ VERIFICAR UNIDADES NEGATIVAS
                if (totalUnits < 0) {
                  console.log(
                    `⚠️  Corrección UNIDADES ${workerName} -> ${clientName}.${docName}: unidades negativas (${totalUnits})`
                  );
                  correctionsMade.inconsistenciesFound++;
                }

                if (totalUnits > 0) {
                  workerClients[clientName][docName] = {
                    total_units_for_pay: totalUnits,
                  };

                  workerUnitsFromWork += totalUnits;
                  totalUnitsProcessed += totalUnits;
                  totalClientsProcessed++;
                  console.log(
                    `📝 ${workerName} -> ${clientName}.${docName}: ${totalUnits} unidades`
                  );
                }
              }
            }
          }
        }

        // ✅ ACTUALIZAR PAGO SI HAY CORRECCIONES
        if (paymentCorrected) {
          workerNeedsUpdate = true;
          workerUpdates.push({
            updateOne: {
              filter: { _id: payment._id },
              update: { $set: paymentUpdates },
            },
          });
        }
      }

      // ✅ APLICAR ACTUALIZACIONES MASIVAS SI HAY CORRECCIONES
      if (workerNeedsUpdate && workerUpdates.length > 0) {
        console.log(
          `🔄 Aplicando ${workerUpdates.length} correcciones para ${workerName}...`
        );
        const updateResult = await workersPaymentsCollection.bulkWrite(
          workerUpdates
        );
        correctionsMade.paymentsFixed += updateResult.modifiedCount || 0;
        correctionsMade.workersUpdated++;
      }

      // ✅ PROCESAR BONO DEL TRABAJADOR
      if (workerBonus !== 0) {
        monthResume[workerName].bonus = workerBonus;
        totalBonusProcessed += workerBonus;
        correctionsMade.bonusesProcessed++;
        console.log(`💰 Bonus ${workerName}: ${workerBonus} unidades`);
      }

      // ✅ CALCULAR TOTAL FINAL DEL TRABAJADOR (TRABAJOS + BONUS)
      const workerTotalUnits = workerUnitsFromWork + workerBonus;

      // ✅ ACTUALIZAR RESUMEN DEL TRABAJADOR
      monthResume[workerName] = {
        ...workerClients, // Clientes y documentos
        ...(workerBonus !== 0 && { bonus: workerBonus }), // Incluir bonus solo si no es 0
        total_units: workerTotalUnits,
        units_from_work: workerUnitsFromWork,
      };

      console.log(`📊 RESUMEN ${workerName}:`);
      console.log(`   🛠️  Unidades de trabajo: ${workerUnitsFromWork}`);
      console.log(`   💰 Bonus: ${workerBonus}`);
      console.log(`   🧮 TOTAL: ${workerTotalUnits} unidades`);

      totalWorkersProcessed++;
    }

    // ✅ ACTUALIZAR RESUMEN EN BASE DE DATOS
    let dbResult = { modifiedCount: 0 };
    if (Object.keys(monthResume).length > 0) {
      dbResult = await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $set: {
            [`${yearField}.${monthField}`]: monthResume,
            updated_at: new Date(),
          },
        },
        { upsert: true }
      );
    } else {
      dbResult = await resumesCollection.updateOne(
        { _id: new ObjectId(WORKER_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}`]: "",
          },
          $set: {
            updated_at: new Date(),
          },
        }
      );
    }

    const result = {
      workersProcessed: totalWorkersProcessed,
      clientsProcessed: totalClientsProcessed,
      totalUnits: totalUnitsProcessed,
      totalBonus: totalBonusProcessed,
      dbModified: dbResult.modifiedCount || 0,
      correctionsMade: correctionsMade,
    };

    console.log(`📈 RESUMEN TRABAJADORES CON CORRECCIONES:`, result);
    return result;
  } catch (error) {
    console.error("❌ Error en recalculateAndFixWorkerResume:", error);
    throw error;
  }
};

// ==================== FUNCIÓN PARA RECALCULAR TOTAL_UNITS DESDE CERO ====================
const recalculateTotalUnitsFromWork = async (database, year, month) => {
  try {
    console.log(`🔧 RECALCULANDO TOTAL_UNITS DESDE CERO para ${year}-${month}`);

    const clientsCollection = database.collection("Clients");
    const yearField = `year_${year}`;
    const monthField = `month_${month.toString().padStart(2, "0")}`;

    // Obtener TODOS los clientes activos
    const clients = await clientsCollection
      .find({ perfil_state: "active" })
      .toArray();
    console.log(
      `👥 Procesando ${clients.length} clientes para recalcular units`
    );

    let totalClientsUpdated = 0;
    let totalDocumentsRecalculated = 0;
    let totalUnitsChanged = 0;

    for (const client of clients) {
      const clientName = client.name;
      const clientYearData = client[yearField];
      if (!clientYearData) continue;

      const monthData = clientYearData[monthField];
      if (!monthData || !monthData.doit_work) continue;

      let clientNeedsUpdate = false;
      const clientUpdates = {};
      const doitWorkUpdates = {};

      // PROCESAR CADA DOCUMENTO DEL CLIENTE
      for (const [docName, docData] of Object.entries(monthData.doit_work)) {
        if (docData && typeof docData === "object") {
          // ✅ RECALCULAR TOTAL_UNITS DESDE LOS TRABAJOS REALES
          const recalculatedUnits =
            calculateTotalUnitsFromDocumentWork(docData);
          const currentUnits = docData.total_units || 0;

          // Si hay diferencia, actualizar
          if (recalculatedUnits !== currentUnits) {
            console.log(
              `🔄 ${clientName}.${docName}: recalculando units (${currentUnits} → ${recalculatedUnits})`
            );

            // Mantener el paid actual y recalcular debt
            const currentPaid = docData.total_paid || 0;
            const newDebt = Math.max(0, recalculatedUnits - currentPaid);

            doitWorkUpdates[docName] = {
              ...docData,
              total_units: recalculatedUnits,
              total_paid: currentPaid,
              total_debt: newDebt,
            };

            clientNeedsUpdate = true;
            totalDocumentsRecalculated++;
            totalUnitsChanged += Math.abs(recalculatedUnits - currentUnits);

            console.log(`   💰 Paid: $${currentPaid}, New Debt: $${newDebt}`);
          }
        }
      }

      // APLICAR ACTUALIZACIONES AL CLIENTE
      if (clientNeedsUpdate) {
        clientUpdates[`${yearField}.${monthField}.doit_work`] = {
          ...monthData.doit_work,
          ...doitWorkUpdates,
        };

        await clientsCollection.updateOne(
          { _id: client._id },
          { $set: clientUpdates }
        );

        totalClientsUpdated++;
        console.log(`✅ ${clientName}: actualizado con units recalculadas`);
      }
    }

    const result = {
      clientsProcessed: clients.length,
      clientsUpdated: totalClientsUpdated,
      documentsRecalculated: totalDocumentsRecalculated,
      totalUnitsChanged: totalUnitsChanged,
      message: `Total_units recalculados desde cero para ${year}-${month}`,
    };

    console.log(`📊 RESULTADO RECALCULACIÓN:`, result);
    return result;
  } catch (error) {
    console.error("❌ Error en recalculateTotalUnitsFromWork:", error);
    throw error;
  }
};

// ==================== FUNCIÓN MEJORADA PARA CALCULAR UNIDADES DESDE TRABAJOS ====================
const calculateTotalUnitsFromDocumentWork = (docData) => {
  let totalUnits = 0;
  const WORK_RATES = {
    notes: 1.0,
    bill: 1.0,
    open: 1.0,
    spr: 1.0,
    upload_notes: 1.0,
  };

  // PROCESAR CADA TIPO DE TRABAJO
  const workTypes = ["notes", "bill", "open", "spr", "upload_notes"];

  workTypes.forEach((workType) => {
    if (docData[workType] && typeof docData[workType] === "object") {
      Object.values(docData[workType]).forEach((workItem) => {
        if (workItem && typeof workItem === "object") {
          // Sumar unidades directamente si existen
          if (workItem.units !== undefined) {
            totalUnits += Number(workItem.units) || 0;
          }
          // O calcular basado en cantidad y tarifa
          else if (workItem.quantity !== undefined) {
            const quantity = Number(workItem.quantity) || 0;
            const rate = WORK_RATES[workType] || 1.0;
            totalUnits += quantity * rate;
          }
        }
      });
    }
  });

  return Math.round(totalUnits * 10) / 10; // Redondear a 1 decimal
};

// ==================== RECALCULAR Y CORREGIR RESUMEN DE CLIENTES (MODIFICADA) ====================
const recalculateAndFixClientResume = async (database, year, month) => {
  try {
    console.log(
      `🔧 Recalculando y CORRIGIENDO resumen de CLIENTES para ${year}-${month}`
    );

    const clientsCollection = database.collection("Clients");
    const resumesCollection = database.collection("Resumes");

    const yearField = `year_${year}`;
    const monthField = `month_${month.toString().padStart(2, "0")}`;

    // ✅ VERIFICAR Y CREAR DOCUMENTO DE RESUMEN SI NO EXISTE
    await ensureResumeDocumentExists(
      resumesCollection,
      CLIENT_RESUME_ID,
      "Clientes"
    );

    // Obtener TODOS los clientes activos (ya con units recalculados)
    const clients = await clientsCollection
      .find({ perfil_state: "active" })
      .toArray();
    console.log(`👥 Procesando ${clients.length} clientes activos`);

    const monthResume = {};
    let totalClientsProcessed = 0;
    let totalDocumentsProcessed = 0;
    let totalUnits = 0;

    // ✅ CONTADORES DE CORRECCIONES
    const correctionsMade = {
      clientsFixed: 0,
      bonusFixed: 0,
      documentsFixed: 0,
      inconsistenciesFound: 0,
    };

    for (const client of clients) {
      const clientName = client.name;
      const clientYearData = client[yearField];
      let clientNeedsUpdate = false;
      const clientUpdates = {};

      if (!clientYearData) {
        console.log(`ℹ️  Cliente ${clientName} no tiene datos para ${year}`);
        continue;
      }

      const monthData = clientYearData[monthField];
      if (!monthData) {
        console.log(
          `ℹ️  Cliente ${clientName} no tiene datos para ${year}-${month}`
        );
        continue;
      }

      // ✅ INICIALIZAR CLIENTE EN RESUMEN
      monthResume[clientName] = {
        doit_work: {},
        bonus: null,
      };

      // ✅ PROCESAR Y CORREGIR BONUS DEL CLIENTE
      if (monthData.bonus !== undefined && monthData.bonus !== null) {
        const bonus = monthData.bonus;
        let bonusUnits = 0;
        let bonusDebt = 0;

        if (typeof bonus === "object") {
          bonusUnits = bonus.units || 0;
          bonusDebt = bonus.debt || 0;
        } else {
          bonusUnits = Number(bonus) || 0;
          bonusDebt = 0;
        }

        const bonusPaid = bonusUnits - bonusDebt;

        // ✅ VERIFICAR Y CORREGIR INCONSISTENCIAS EN BONUS
        if (bonusPaid < 0) {
          console.log(
            `⚠️  Corrección BONUS ${clientName}: paid negativo (${bonusPaid}), ajustando debt`
          );
          bonusDebt = bonusUnits; // Ajustar debt para que paid sea 0
          correctionsMade.bonusFixed++;
          correctionsMade.inconsistenciesFound++;
          clientNeedsUpdate = true;
          clientUpdates[`${yearField}.${monthField}.bonus`] = {
            units: bonusUnits,
            debt: bonusDebt,
          };
        }

        monthResume[clientName].bonus = {
          total_units: bonusUnits,
          total_paid: bonusPaid,
          total_debt: bonusDebt,
        };

        totalUnits += bonusUnits;
        console.log(`💰 Bonus ${clientName}: ${bonusUnits} unidades`);
      }

      // ✅ PROCESAR Y CORREGIR TRABAJOS (doit_work) - AHORA CON UNITS RECALCULADOS
      if (monthData.doit_work && typeof monthData.doit_work === "object") {
        const doitWorkUpdates = {};

        for (const [docName, docData] of Object.entries(monthData.doit_work)) {
          if (docData && typeof docData === "object") {
            let docUnits = docData.total_units || 0;
            let docPaid = docData.total_paid || 0;
            let docDebt = docData.total_debt || 0;

            // ✅ CORREGIR INCONSISTENCIAS EN DOCUMENTOS (los units ya están recalculados)
            let documentCorrected = false;

            // 1. Verificar que paid + debt = total_units
            const sumPaidDebt = docPaid + docDebt;
            if (Math.abs(sumPaidDebt - docUnits) > 0.1) {
              // Tolerancia para decimales
              console.log(
                `⚠️  Corrección DOC ${clientName}.${docName}: units (${docUnits}) ≠ paid (${docPaid}) + debt (${docDebt})`
              );
              correctionsMade.inconsistenciesFound++;

              // Ajustar debt para que coincida con units recalculados
              docDebt = Math.max(0, docUnits - docPaid);
              console.log(`   Ajustando debt a: ${docDebt}`);

              correctionsMade.documentsFixed++;
              documentCorrected = true;
            }

            // 2. Verificar que paid no sea mayor que units
            if (docPaid > docUnits) {
              console.log(
                `⚠️  Corrección DOC ${clientName}.${docName}: paid (${docPaid}) > units (${docUnits})`
              );
              docPaid = docUnits;
              docDebt = 0;
              correctionsMade.documentsFixed++;
              correctionsMade.inconsistenciesFound++;
              documentCorrected = true;
            }

            // ✅ APLICAR CORRECCIONES AL CLIENTE SI ES NECESARIO
            if (documentCorrected) {
              clientNeedsUpdate = true;
              doitWorkUpdates[docName] = {
                ...docData,
                total_units: docUnits,
                total_paid: docPaid,
                total_debt: docDebt,
              };
            }

            monthResume[clientName].doit_work[docName] = {
              total_units: docUnits,
              total_paid: docPaid,
              total_debt: docDebt,
            };

            totalUnits += docUnits;
            totalDocumentsProcessed++;
            console.log(`📄 ${clientName}.${docName}: ${docUnits} unidades`);
          }
        }

        // ✅ APLICAR ACTUALIZACIONES DE DOIT_WORK SI HAY CORRECCIONES
        if (Object.keys(doitWorkUpdates).length > 0) {
          clientUpdates[`${yearField}.${monthField}.doit_work`] = {
            ...monthData.doit_work,
            ...doitWorkUpdates,
          };
        }
      }

      // ✅ LIMPIAR BONUS SI ES NULL
      if (monthResume[clientName].bonus === null) {
        delete monthResume[clientName].bonus;
      }

      // ✅ ACTUALIZAR CLIENTE EN LA BASE DE DATOS SI HAY CORRECCIONES
      if (clientNeedsUpdate) {
        console.log(
          `🔄 Actualizando cliente ${clientName} con correcciones...`
        );
        await clientsCollection.updateOne(
          { _id: client._id },
          { $set: clientUpdates }
        );
        correctionsMade.clientsFixed++;
        console.log(`✅ Cliente ${clientName} actualizado correctamente`);
      }

      totalClientsProcessed++;
    }

    // ✅ ACTUALIZAR RESUMEN EN BASE DE DATOS
    let dbResult = { modifiedCount: 0 };
    if (Object.keys(monthResume).length > 0) {
      dbResult = await resumesCollection.updateOne(
        { _id: new ObjectId(CLIENT_RESUME_ID) },
        {
          $set: {
            [`${yearField}.${monthField}`]: monthResume,
            updated_at: new Date(),
          },
        },
        { upsert: true }
      );
    } else {
      dbResult = await resumesCollection.updateOne(
        { _id: new ObjectId(CLIENT_RESUME_ID) },
        {
          $unset: {
            [`${yearField}.${monthField}`]: "",
          },
          $set: {
            updated_at: new Date(),
          },
        }
      );
    }

    const result = {
      clientsProcessed: totalClientsProcessed,
      documentsProcessed: totalDocumentsProcessed,
      totalUnits: totalUnits,
      dbModified: dbResult.modifiedCount || 0,
      correctionsMade: correctionsMade,
    };

    console.log(`📈 RESUMEN CLIENTES CON CORRECCIONES:`, result);
    return result;
  } catch (error) {
    console.error("❌ Error en recalculateAndFixClientResume:", error);
    throw error;
  }
};

// ==================== FUNCIONES AUXILIARES ====================

const ensureResumeDocumentExists = async (
  resumesCollection,
  resumeId,
  type
) => {
  try {
    const existingResume = await resumesCollection.findOne({
      _id: new ObjectId(resumeId),
    });

    if (!existingResume) {
      console.log(`📄 Creando nuevo documento de resumen para ${type}`);
      await resumesCollection.insertOne({
        _id: new ObjectId(resumeId),
        type: type,
        created_at: new Date(),
        updated_at: new Date(),
      });
      console.log(`✅ Documento de resumen para ${type} creado exitosamente`);
    } else {
      console.log(`✅ Documento de resumen para ${type} ya existe`);
    }
  } catch (error) {
    console.error(`❌ Error verificando/creando resumen para ${type}:`, error);
    throw error;
  }
};

// Función para calcular unidades que IGNORA el campo bonus
const calculateTotalUnitsFromDocument = (docData) => {
  let totalUnits = 0;

  const calculateRecursive = (obj, path = "") => {
    if (typeof obj !== "object" || obj === null) return;

    // Si encontramos unidades directas y NO estamos en un campo bonus
    if (obj.units !== undefined && !path.includes("bonus")) {
      totalUnits += Number(obj.units) || 0;
    }

    // Buscar recursivamente en todas las propiedades, excluyendo bonus
    Object.entries(obj).forEach(([key, value]) => {
      if (key !== "bonus" && typeof value === "object" && value !== null) {
        calculateRecursive(value, `${path}.${key}`);
      }
    });
  };

  calculateRecursive(docData);
  return totalUnits;
};
