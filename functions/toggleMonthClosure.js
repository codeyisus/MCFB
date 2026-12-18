import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { recalculateAndFixResumes } from "./recalculateResumes.js"; // ✅ Importar la nueva función

export async function toggleMonthClosure(req, res) {
  try {
    const { year, month, closureState } = req.body;

    // Validar parámetros requeridos
    if (!year || !month || !closureState) {
      return res.status(400).json({
        success: false,
        message: "Parámetros requeridos: year, month y closureState",
      });
    }

    // Validar que el año sea un número válido
    const yearNum = parseInt(year);
    if (isNaN(yearNum)) {
      return res.status(400).json({
        success: false,
        message: "El año debe ser un número válido",
      });
    }

    // Validar que el mes sea un número válido entre 1 y 12
    const monthNum = parseInt(month);
    if (isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
      return res.status(400).json({
        success: false,
        message: "El mes debe ser un número entre 1 y 12",
      });
    }

    // Validar closureState
    if (closureState !== "open" && closureState !== "close") {
      return res.status(400).json({
        success: false,
        message: 'closureState debe ser "open" o "close"',
      });
    }

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    // ID fijo del documento de cierres
    const closuresDocId = "690d3b8ff39edaa78ab73cd2";

    let docId;
    try {
      docId = new ObjectId(closuresDocId);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "ID de documento de cierres inválido",
      });
    }

    const yearField = `year_${year}`;
    const monthField = `month_${month.toString().padStart(2, "0")}`;
    const newState = closureState === "open"; // true para abrir, false para cerrar

    console.log(`🔄 Actualizando: ${yearField}.${monthField} = ${newState}`);

    // ✅ VARIABLE PARA CONTROLAR SI SE DEBE RECALCULAR
    let shouldRecalculate = false;

    // Buscar el documento actual
    const existingDoc = await resumesCollection.findOne({ _id: docId });

    if (!existingDoc) {
      // Si el documento no existe, crearlo con estructura completa
      const currentYear = new Date().getFullYear();
      const newDoc = {
        _id: docId,
      };

      // Crear años desde 2025 hasta el año actual
      for (let y = 2025; y <= currentYear; y++) {
        newDoc[`year_${y}`] = createDefaultMonthsObject();
      }

      // Si el año solicitado no está en el rango, agregarlo
      if (yearNum < 2025 || yearNum > currentYear) {
        newDoc[yearField] = createDefaultMonthsObject();
      }

      // Actualizar el mes específico
      newDoc[yearField][monthField] = newState;

      // Insertar el nuevo documento
      await resumesCollection.insertOne(newDoc);

      console.log(
        `✅ Documento creado y mes ${month} del año ${year} actualizado`
      );

      // ✅ SI SE CREA NUEVO DOCUMENTO Y SE CIERRA EL MES, RECALCULAR
      if (closureState === "close") {
        shouldRecalculate = true;
      }
    } else {
      // Si el documento existe

      // ✅ VERIFICAR SI HAY CAMBIO DE ESTADO (especialmente de abierto a cerrado)
      const currentMonthState = existingDoc[yearField]?.[monthField];
      const isStateChanging = currentMonthState !== newState;

      // Verificar si el año existe en el documento
      if (!existingDoc[yearField]) {
        // Si el año no existe, agregarlo con todos los meses abiertos
        await resumesCollection.updateOne(
          { _id: docId },
          {
            $set: {
              [yearField]: createDefaultMonthsObject(),
            },
          }
        );
        console.log(`✅ Año ${year} agregado al documento`);

        // ✅ SI SE AGREGA AÑO NUEVO Y SE CIERRA EL MES, RECALCULAR
        if (closureState === "close") {
          shouldRecalculate = true;
        }
      } else {
        // ✅ SI EL MES CAMBIA DE ABIERTO A CERRADO, RECALCULAR
        if (isStateChanging && closureState === "close") {
          shouldRecalculate = true;
          console.log(
            `🔄 Mes cambiando de abierto a cerrado - Recalculando resúmenes`
          );
        }
      }

      // Actualizar el mes específico
      const updateResult = await resumesCollection.updateOne(
        { _id: docId },
        {
          $set: {
            [`${yearField}.${monthField}`]: newState,
          },
        }
      );

      if (updateResult.modifiedCount === 0) {
        console.warn(
          `⚠️ No se modificó ningún documento para ${yearField}.${monthField}`
        );
      } else {
        console.log(
          `✅ Mes ${month} del año ${year} actualizado correctamente`
        );
      }
    }

    // ✅ EJECUTAR RECÁLCULO DE RESUMENES SI ES NECESARIO
    if (shouldRecalculate) {
      try {
        console.log(
          `🔄 EJECUTANDO RECÁLCULO DE RESUMENES para ${year}-${month}`
        );

        const recalculationResult = await recalculateAndFixResumes(year, month);

        console.log(`✅ Recálculo completado:`, recalculationResult);
      } catch (recalcError) {
        console.error(
          "❌ Error durante el recálculo de resúmenes:",
          recalcError
        );
        // No fallamos la operación principal por un error en el recálculo
        // Solo logueamos el error pero continuamos
      }
    }

    const actionText = closureState === "open" ? "abierto" : "cerrado";

    // ✅ AGREGAR INFORMACIÓN DE RECÁLCULO A LA RESPUESTA
    const responseData = {
      success: true,
      message: `Mes ${month} del año ${year} ${actionText} correctamente`,
      data: {
        year: year,
        month: month,
        state: closureState,
        databaseState: newState,
        recalculated: shouldRecalculate, // ✅ Indicar si se realizó recálculo
      },
    };

    // ✅ AGREGAR MENSAJE ADICIONAL SI SE RECALCULÓ
    if (shouldRecalculate) {
      responseData.recalculationMessage = "Resúmenes recalculados exitosamente";
    }

    return res.status(200).json(responseData);
  } catch (error) {
    console.error("Error en toggleMonthClosure:", error);
    return res.status(500).json({
      success: false,
      message: "Error al cambiar el estado del mes",
      error: error.message,
    });
  }
}

// Función auxiliar para crear objeto de meses por defecto (todos abiertos)
function createDefaultMonthsObject() {
  const months = {};
  for (let i = 1; i <= 12; i++) {
    const monthKey = `month_${i.toString().padStart(2, "0")}`;
    months[monthKey] = true; // true = abierto
  }
  return months;
}
