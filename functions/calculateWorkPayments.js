import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { updateClientResume } from "./updateClientResume.js";

// ==================== CONSTANTES Y CONFIGURACIÓN ====================
const WORK_PATH_PREFIXES = {
  YEAR: "year_",
  MONTH: "month_",
};

const WORKER_STATES = {
  PAID: "paid",
  UNPAID: "unpaid",
};

const EXCLUDED_WORK_TYPES = ["total_", "documents"];
const INDIVIDUAL_WORK_TYPES = ["notes", "open", "spr"];
const NESTED_WORK_TYPES = ["bill", "upload_notes"];

// ==================== CLASE PRINCIPAL ====================
class PaymentProcessor {
  constructor(clientId) {
    this.clientId = clientId.trim();
    this.updates = {};
    this.modifiedWorkKeys = new Set();
    this.maxRetries = 3;
    this.processedStats = {
      totalUnits: 0,
      totalPaid: 0,
      totalDebt: 0,
      workersProcessed: 0,
      documentsProcessed: 0,
      bonusCalculation: {
        totalNegative: 0,
        totalPositive: 0,
        monthsProcessed: 0,
        details: [],
      },
    };

    this.processingStartTime = new Date();
    this.calculationId = `${
      this.clientId
    }_${this.processingStartTime.getTime()}`;
  }

  // ==================== LOGGING ====================
  log(level, message, data = null) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] [${level}] [${this.calculationId}] ${message}`;

    if (data) {
      console.log(logMessage, data);
    } else {
      console.log(logMessage);
    }
  }

  // ==================== VALIDACIONES ====================
  isValidWorkType(workType) {
    return (
      !EXCLUDED_WORK_TYPES.some((prefix) => workType.startsWith(prefix)) &&
      workType !== "documents"
    );
  }

  isValidWorkerData(workerData) {
    return (
      workerData &&
      typeof workerData === "object" &&
      Object.keys(workerData).length > 0
    );
  }

  isWorkPath(key) {
    return key.startsWith(WORK_PATH_PREFIXES.YEAR);
  }

  isMonthPath(key) {
    return key.startsWith(WORK_PATH_PREFIXES.MONTH);
  }

  // ==================== CÁLCULO DE PAGOS TOTALES ====================
  calculateTotalPayments(client) {
    console.log("🔍 === DEBUG DETALLADO DE PAGOS ===");
    console.log("Cliente:", client.name);
    console.log("client_payments:", client.client_payments);
    console.log("Tipo:", typeof client.client_payments);

    if (!client.client_payments) {
      console.log("❌ client_payments es undefined/null");
      return 0;
    }

    if (!Array.isArray(client.client_payments)) {
      console.log(
        "❌ client_payments NO es un array:",
        typeof client.client_payments
      );
      return 0;
    }

    console.log(`📊 Número de pagos: ${client.client_payments.length}`);

    const totalPayments = client.client_payments.reduce(
      (total, payment, index) => {
        console.log(`\n🔎 Pago ${index}:`, payment);
        console.log(`   Tipo de pago:`, typeof payment);

        if (payment && typeof payment === "object") {
          console.log(`   Campos del pago:`, Object.keys(payment));
          console.log(`   payment.amount:`, payment.amount);
          console.log(`   Tipo de amount:`, typeof payment.amount);
        }

        const amount = Number(payment?.amount) || 0;
        console.log(`   → Amount convertido: ${amount}u`);

        return total + amount;
      },
      0
    );

    console.log(`💰 Total de pagos calculado: ${totalPayments}u`);
    console.log("=== FIN DEBUG PAGOS ===\n");

    return totalPayments;
  }

  // ==================== CÁLCULO SOLO DE DESCUENTOS (BONOS NEGATIVOS) ====================
  calculateNegativeBonus(client) {
    let totalNegativeBonus = 0;

    this.log("DEBUG", "=== INICIANDO CÁLCULO DE DESCUENTOS ===");

    for (const yearKey of Object.keys(client)) {
      if (!this.isWorkPath(yearKey)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!this.isMonthPath(monthKey)) continue;

        const month = year[monthKey];
        if (month && typeof month === "object" && month.bonus) {
          const bonusObj = month.bonus;
          const bonusUnits = Number(bonusObj.units) || 0;

          // SOLO sumar bonos NEGATIVOS (descuentos) al presupuesto
          if (bonusUnits < 0) {
            const bonusBefore = totalNegativeBonus;
            totalNegativeBonus += Math.abs(bonusUnits); // Convertir a positivo

            this.processedStats.bonusCalculation.details.push({
              year: yearKey,
              month: monthKey,
              units: bonusUnits,
              type: "descuento",
              addedToBudget: Math.abs(bonusUnits),
            });

            this.log(
              "DEBUG",
              `Descuento en ${yearKey}/${monthKey}: ${Math.abs(
                bonusUnits
              )}u | Acumulado: ${bonusBefore}u → ${totalNegativeBonus}u`
            );
          }
        }
      }
    }

    this.processedStats.bonusCalculation.totalNegative = totalNegativeBonus;
    this.log("INFO", `Cálculo descuentos completado: ${totalNegativeBonus}u`);
    return totalNegativeBonus;
  }

  // ==================== CÁLCULO DE PRESUPUESTO TOTAL ====================
  calculateTotalBudget(client) {
    const totalPayments = this.calculateTotalPayments(client);

    // SOLO los bonos negativos (descuentos) se suman al presupuesto
    const negativeBonus = this.calculateNegativeBonus(client);
    const totalBudget = totalPayments + negativeBonus;

    this.log(
      "INFO",
      `Presupuesto total: Pagos(${totalPayments}u) + Descuentos(${negativeBonus}u) = ${totalBudget}u`
    );

    return totalBudget;
  }

  // ==================== PROCESAMIENTO DE BONOS POSITIVOS COMO TRABAJOS ====================
  processBonusAsWork(client, remainingBudget) {
    let currentBudget = remainingBudget;

    this.log("DEBUG", "=== PROCESANDO BONOS POSITIVOS COMO TRABAJOS ===");

    for (const yearKey of Object.keys(client)) {
      if (!this.isWorkPath(yearKey)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!this.isMonthPath(monthKey)) continue;

        const month = year[monthKey];
        if (month && typeof month === "object" && month.bonus) {
          const bonusObj = month.bonus;
          const bonusUnits = Number(bonusObj.units) || 0;

          // SOLO procesar bonos POSITIVOS como trabajos
          if (bonusUnits > 0) {
            const bonusPath = `${yearKey}.${monthKey}.bonus`;

            let newDebt, state, amountToPay;

            if (currentBudget <= 0) {
              newDebt = bonusUnits;
              state = WORKER_STATES.UNPAID;
              amountToPay = 0;
            } else {
              amountToPay = Math.min(currentBudget, bonusUnits);
              newDebt = bonusUnits - amountToPay;
              state = newDebt === 0 ? WORKER_STATES.PAID : WORKER_STATES.UNPAID;
            }

            // Actualizar campos del bono como si fuera un trabajo
            this.updates[`${bonusPath}.debt`] = newDebt;
            this.updates[`${bonusPath}.state`] = state;
            this.updates[`${bonusPath}.paid`] = amountToPay;

            this.processedStats.totalPaid += amountToPay;
            this.processedStats.totalDebt += newDebt;
            this.processedStats.totalUnits += bonusUnits;
            this.processedStats.bonusCalculation.totalPositive += bonusUnits;

            currentBudget -= amountToPay;

            this.log(
              "DEBUG",
              `Bono procesado en ${yearKey}/${monthKey}: ${bonusUnits}u | Pagado: ${amountToPay}u | Deuda: ${newDebt}u | Presupuesto restante: ${currentBudget}u`
            );
          }
        }
      }
    }

    return currentBudget;
  }

  // ==================== PROCESAMIENTO DE TRABAJOS NORMALES ====================
  processWorkerWork(workPath, worker, remainingBudget, workType, workerKey) {
    const units = Number(worker.units) || 0;
    this.processedStats.totalUnits += units;

    let newDebt, state, amountToPay;

    if (remainingBudget <= 0) {
      newDebt = units;
      state = WORKER_STATES.UNPAID;
      amountToPay = 0;
    } else {
      amountToPay = Math.min(remainingBudget, units);
      newDebt = units - amountToPay;
      state = newDebt === 0 ? WORKER_STATES.PAID : WORKER_STATES.UNPAID;
    }

    this.updates[`${workPath}.debt`] = newDebt;
    this.updates[`${workPath}.state`] = state;

    this.processedStats.totalPaid += amountToPay;
    this.processedStats.totalDebt += newDebt;
    this.processedStats.workersProcessed++;

    return amountToPay;
  }

  processNestedWork(workPath, nestedWork, remainingBudget, workType) {
    const units = Number(nestedWork.units) || 0;
    this.processedStats.totalUnits += units;

    let newDebt, state, amountToPay;

    if (remainingBudget <= 0) {
      newDebt = units;
      state = WORKER_STATES.UNPAID;
      amountToPay = 0;
    } else {
      amountToPay = Math.min(remainingBudget, units);
      newDebt = units - amountToPay;
      state = newDebt === 0 ? WORKER_STATES.PAID : WORKER_STATES.UNPAID;
    }

    this.updates[`${workPath}.debt`] = newDebt;
    this.updates[`${workPath}.state`] = state;

    this.processedStats.totalPaid += amountToPay;
    this.processedStats.totalDebt += newDebt;
    this.processedStats.workersProcessed++;

    return amountToPay;
  }

  processAllWorks(client, totalBudget) {
    let remainingBudget = totalBudget;
    this.processedStats.documentsProcessed = 0;

    this.log(
      "INFO",
      `Iniciando procesamiento de trabajos con presupuesto: ${totalBudget}u`
    );

    // PRIMERO: Procesar bonos positivos (consumen presupuesto)
    remainingBudget = this.processBonusAsWork(client, remainingBudget);

    // LUEGO: Procesar trabajos normales
    for (const yearKey of Object.keys(client)) {
      if (!this.isWorkPath(yearKey)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!this.isMonthPath(monthKey)) continue;

        const month = year[monthKey];
        if (month.doit_work && typeof month.doit_work === "object") {
          const works = month.doit_work;

          for (const workKey of Object.keys(works)) {
            const work = works[workKey];
            if (!work || typeof work !== "object") continue;

            this.processedStats.documentsProcessed++;

            for (const workType of Object.keys(work)) {
              if (!this.isValidWorkType(workType)) continue;

              const workData = work[workType];
              if (!this.isValidWorkerData(workData)) continue;

              const basePath = `${yearKey}.${monthKey}.doit_work.${workKey}.${workType}`;

              if (INDIVIDUAL_WORK_TYPES.includes(workType)) {
                for (const workerKey of Object.keys(workData)) {
                  const worker = workData[workerKey];
                  const workerPath = `${basePath}.${workerKey}`;

                  const paid = this.processWorkerWork(
                    workerPath,
                    worker,
                    remainingBudget,
                    workType,
                    workerKey
                  );
                  remainingBudget -= paid;

                  this.addWorkKey(yearKey, monthKey, workKey);
                }
              } else if (NESTED_WORK_TYPES.includes(workType)) {
                const nestedWork = workData[workType];
                if (nestedWork && typeof nestedWork === "object") {
                  const nestedPath = `${basePath}.${workType}`;

                  const paid = this.processNestedWork(
                    nestedPath,
                    nestedWork,
                    remainingBudget,
                    workType
                  );
                  remainingBudget -= paid;

                  this.addWorkKey(yearKey, monthKey, workKey);
                }
              }
            }
          }
        }
      }
    }

    this.log(
      "INFO",
      `Procesamiento completado: ${this.processedStats.documentsProcessed} documentos, ${this.processedStats.workersProcessed} trabajadores, Presupuesto restante: ${remainingBudget}u`
    );

    return { remainingBudget };
  }

  // ==================== ACTUALIZACIÓN DE TOTALES ====================
  calculateDocumentTotals(workData) {
    let totalDebt = 0;
    let totalUnits = 0;
    let totalPaid = 0;

    for (const workType of Object.keys(workData)) {
      if (!this.isValidWorkType(workType)) continue;

      const workers = workData[workType];
      if (!this.isValidWorkerData(workers)) continue;

      if (INDIVIDUAL_WORK_TYPES.includes(workType)) {
        for (const workerKey of Object.keys(workers)) {
          const worker = workers[workerKey];
          const units = Number(worker.units) || 0;
          const debt = Number(worker.debt) || 0;

          totalUnits += units;
          totalDebt += debt;
          totalPaid += units - debt;
        }
      } else if (NESTED_WORK_TYPES.includes(workType)) {
        const nestedWork = workers[workType];
        if (nestedWork && typeof nestedWork === "object") {
          const units = Number(nestedWork.units) || 0;
          const debt = Number(nestedWork.debt) || 0;

          totalUnits += units;
          totalDebt += debt;
          totalPaid += units - debt;
        }
      }
    }

    return { totalPaid, totalDebt, totalUnits };
  }

  updateDocumentTotals(client) {
    for (const yearKey of Object.keys(client)) {
      if (!this.isWorkPath(yearKey)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!this.isMonthPath(monthKey)) continue;

        const month = year[monthKey];
        if (month.doit_work && typeof month.doit_work === "object") {
          const works = month.doit_work;

          for (const workKey of Object.keys(works)) {
            const work = works[workKey];
            const totals = this.calculateDocumentTotals(work);

            this.updates[
              `${yearKey}.${monthKey}.doit_work.${workKey}.total_paid`
            ] = totals.totalPaid;
            this.updates[
              `${yearKey}.${monthKey}.doit_work.${workKey}.total_debt`
            ] = totals.totalDebt;
            this.updates[
              `${yearKey}.${monthKey}.doit_work.${workKey}.total_units`
            ] = totals.totalUnits;
          }
        }
      }
    }
  }

  // ==================== LIMPIEZA DE DOCUMENTOS VACÍOS ====================
  async cleanupEmptyDocuments(client) {
    let emptyDocumentsFound = 0;
    let fieldsCleaned = 0;

    for (const yearKey of Object.keys(client)) {
      if (!this.isWorkPath(yearKey)) continue;

      const year = client[yearKey];
      for (const monthKey of Object.keys(year)) {
        if (!this.isMonthPath(monthKey)) continue;

        const month = year[monthKey];
        if (month.doit_work && typeof month.doit_work === "object") {
          const works = month.doit_work;

          for (const workKey of Object.keys(works)) {
            const work = works[workKey];

            const hasRealWork = Object.keys(work).some(
              (key) =>
                !key.startsWith("total_") &&
                key !== "documents" &&
                work[key] !== null &&
                work[key] !== undefined &&
                (typeof work[key] !== "object" ||
                  Object.keys(work[key]).length > 0)
            );

            if (!hasRealWork) {
              this.updates[
                `${yearKey}.${monthKey}.doit_work.${workKey}.total_paid`
              ] = undefined;
              this.updates[
                `${yearKey}.${monthKey}.doit_work.${workKey}.total_debt`
              ] = undefined;
              this.updates[
                `${yearKey}.${monthKey}.doit_work.${workKey}.total_units`
              ] = undefined;

              fieldsCleaned += 3;

              const remainingFields = Object.keys(work).filter(
                (key) => work[key] !== null && work[key] !== undefined
              );

              if (remainingFields.length === 0) {
                this.updates[`${yearKey}.${monthKey}.doit_work.${workKey}`] =
                  undefined;
                emptyDocumentsFound++;
                this.log(
                  "DEBUG",
                  `Documento vacío eliminado: ${yearKey}.${monthKey}.${workKey}`
                );
              }
            }
          }
        }
      }
    }

    if (emptyDocumentsFound > 0 || fieldsCleaned > 0) {
      this.log(
        "INFO",
        `Limpieza completada: ${emptyDocumentsFound} documentos vacíos eliminados, ${fieldsCleaned} campos limpiados`
      );
    }
  }

  // ==================== PREPARAR ACTUALIZACIÓN FINAL ====================
  prepareFinalUpdate(finalBudget, needRecalculate = false) {
    const finalUpdate = {
      $set: {
        fund: finalBudget,
        need_recalculate: needRecalculate,
        updated_at: new Date(),
        ...this.updates,
      },
    };

    const unsetFields = {};
    Object.keys(this.updates).forEach((key) => {
      if (this.updates[key] === undefined) {
        unsetFields[key] = "";
        delete finalUpdate.$set[key];
      }
    });

    if (Object.keys(unsetFields).length > 0) {
      finalUpdate.$unset = unsetFields;
    }

    this.log(
      "DEBUG",
      `Actualización preparada: ${
        Object.keys(finalUpdate.$set || {}).length
      } campos a establecer, ${
        Object.keys(unsetFields).length
      } campos a eliminar`
    );

    return finalUpdate;
  }

  // ==================== MÉTODOS AUXILIARES ====================
  addWorkKey(yearKey, monthKey, workKey) {
    this.modifiedWorkKeys.add(`${yearKey}.${monthKey}.${workKey}`);
  }

  applyUpdatesToClient(client) {
    const updatedClient = JSON.parse(JSON.stringify(client));

    for (const [path, value] of Object.entries(this.updates)) {
      const pathParts = path.split(".");
      let current = updatedClient;

      for (let i = 0; i < pathParts.length - 1; i++) {
        if (!current[pathParts[i]]) {
          current[pathParts[i]] = {};
        }
        current = current[pathParts[i]];
      }

      if (value === undefined) {
        delete current[pathParts[pathParts.length - 1]];
      } else {
        current[pathParts[pathParts.length - 1]] = value;
      }
    }

    return updatedClient;
  }

  async updateClientResumeSafe() {
    try {
      const database = await getDatabase();
      const clientsCollection = database.collection("Clients");
      const updatedClient = await clientsCollection.findOne({
        _id: new ObjectId(this.clientId),
      });

      if (updatedClient) {
        await updateClientResume(updatedClient);
        this.log("INFO", "Resumen del cliente actualizado exitosamente");
      }
    } catch (resumeError) {
      this.log("WARN", "Error actualizando resumen", resumeError.message);
    }
  }

  // ==================== EJECUCIÓN PRINCIPAL ====================
  async execute() {
    this.log("INFO", "🚀 INICIANDO PROCESAMIENTO DE PAGOS");

    for (let retryCount = 0; retryCount < this.maxRetries; retryCount++) {
      try {
        const database = await getDatabase();
        const clientsCollection = database.collection("Clients");

        const client = await clientsCollection.findOne({
          _id: new ObjectId(this.clientId),
        });

        if (!client) {
          throw new Error("Cliente no encontrado");
        }

        if (!client.need_recalculate) {
          this.log("INFO", "No se necesitaba recálculo, finalizando");
          return {
            success: true,
            message: "No se necesitaba recálculo",
            clientName: client.name,
            clientId: client._id,
            skipped: true,
          };
        }

        const originalUpdatedAt = client.updated_at;

        this.updates = {};
        this.modifiedWorkKeys.clear();
        this.processedStats = {
          totalUnits: 0,
          totalPaid: 0,
          totalDebt: 0,
          workersProcessed: 0,
          documentsProcessed: 0,
          bonusCalculation: {
            totalNegative: 0,
            totalPositive: 0,
            monthsProcessed: 0,
            details: [],
          },
        };

        const totalBudget = this.calculateTotalBudget(client);
        const { remainingBudget } = this.processAllWorks(client, totalBudget);

        const updatedClient = this.applyUpdatesToClient(client);
        this.updateDocumentTotals(updatedClient);
        await this.cleanupEmptyDocuments(updatedClient);

        const finalUpdate = this.prepareFinalUpdate(remainingBudget, false);

        const result = await clientsCollection.updateOne(
          {
            _id: new ObjectId(this.clientId),
            updated_at: originalUpdatedAt,
          },
          finalUpdate
        );

        if (result.modifiedCount === 0) {
          throw new Error("Concurrency conflict - reintentando");
        }

        await this.updateClientResumeSafe();

        const finalResult = {
          success: true,
          newFund: remainingBudget,
          needRecalculate: false,
          clientName: client.name,
          clientId: client._id,
          totalBudget: totalBudget,
          remainingBudget: remainingBudget,
          stats: this.processedStats,
          calculationId: this.calculationId,
        };

        this.log("INFO", "✅ PROCESAMIENTO COMPLETADO EXITOSAMENTE");
        return finalResult;
      } catch (error) {
        this.log("ERROR", `Intento ${retryCount + 1} fallido`, error.message);

        if (
          error.message.includes("Concurrency conflict") &&
          retryCount < this.maxRetries - 1
        ) {
          await new Promise((resolve) =>
            setTimeout(resolve, 100 * (retryCount + 1))
          );
          continue;
        }

        throw error;
      }
    }
  }
}

// ==================== FUNCIÓN PÚBLICA PRINCIPAL ====================
export const calculateWorkPayments = async (clientId) => {
  if (!clientId || typeof clientId !== "string") {
    throw new Error("ID de cliente inválido");
  }

  const processor = new PaymentProcessor(clientId);
  return await processor.execute();
};

export { PaymentProcessor };
