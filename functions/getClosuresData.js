import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function getClosuresData(req, res) {
  try {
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

    // Buscar el documento de cierres
    const closuresDoc = await resumesCollection.findOne({ _id: docId });

    const yearsData = [];
    const currentYear = new Date().getFullYear();

    // Generar años desde 2025 hasta el año actual
    for (let year = 2025; year <= currentYear; year++) {
      const yearField = `year_${year}`;
      let monthsData = [];

      // Si el documento existe y tiene datos para este año, usarlos
      if (closuresDoc && closuresDoc[yearField]) {
        const yearData = closuresDoc[yearField];

        // Procesar meses existentes
        Object.keys(yearData).forEach((monthKey) => {
          if (monthKey.startsWith("month_")) {
            const monthNumber = monthKey.replace("month_", "");
            const isOpen = Boolean(yearData[monthKey]);

            monthsData.push({
              month: monthNumber.padStart(2, "0"),
              state: isOpen ? "open" : "closed",
            });
          }
        });
      } else {
        // Si no hay datos para este año, crear meses por defecto (todos abiertos)
        monthsData = createDefaultMonthsArray();
      }

      // Ordenar meses por número
      monthsData.sort((a, b) => parseInt(a.month) - parseInt(b.month));

      yearsData.push({
        year: year.toString(),
        months: monthsData,
      });
    }

    // Ordenar años de más reciente a más antiguo
    yearsData.sort((a, b) => parseInt(b.year) - parseInt(a.year));

    return res.status(200).json({
      success: true,
      message: "Datos de cierres obtenidos correctamente",
      data: yearsData,
    });
  } catch (error) {
    console.error("Error en getClosuresData:", error);
    return res.status(500).json({
      success: false,
      message: "Error al obtener los datos de cierres",
      error: error.message,
    });
  }
}

export async function toggleMonthClosure(req, res) {
  try {
    const { year, month, closureState } = req.body;

    if (!year || !month || !closureState) {
      return res.status(400).json({
        success: false,
        message: "Parámetros requeridos: year, month y closureState",
      });
    }

    // Validar que el año esté entre 2025 y el actual
    const currentYear = new Date().getFullYear();
    const yearNum = parseInt(year);
    if (yearNum < 2025 || yearNum > currentYear) {
      return res.status(400).json({
        success: false,
        message: `El año debe estar entre 2025 y ${currentYear}`,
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
    const monthField = `month_${month.padStart(2, "0")}`;
    const newState = closureState === "open"; // true para abrir, false para cerrar

    // Verificar si el documento existe
    const existingDoc = await resumesCollection.findOne({ _id: docId });

    if (!existingDoc) {
      // Si no existe, crear documento con todos los años desde 2025 hasta el actual
      const newDoc = {
        _id: docId,
      };

      // Agregar todos los años desde 2025 hasta el actual
      for (let y = 2025; y <= currentYear; y++) {
        newDoc[`year_${y}`] = createDefaultMonthsObject();
      }

      // Actualizar el mes específico
      newDoc[yearField][monthField] = newState;

      await resumesCollection.insertOne(newDoc);
    } else {
      // Si el documento existe, asegurarse de que el año exista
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
      }

      // Actualizar el mes específico
      await resumesCollection.updateOne(
        { _id: docId },
        {
          $set: {
            [`${yearField}.${monthField}`]: newState,
          },
        }
      );
    }

    const actionText = closureState === "open" ? "abierto" : "cerrado";

    return res.status(200).json({
      success: true,
      message: `Mes ${month} del año ${year} ${actionText} correctamente`,
      data: {
        year: year,
        month: month,
        state: closureState,
      },
    });
  } catch (error) {
    console.error("Error en toggleMonthClosure:", error);
    return res.status(500).json({
      success: false,
      message: "Error al cambiar el estado del mes",
      error: error.message,
    });
  }
}

// Función auxiliar para crear array de meses por defecto (todos abiertos)
function createDefaultMonthsArray() {
  const months = [];
  for (let i = 1; i <= 12; i++) {
    months.push({
      month: i.toString().padStart(2, "0"),
      state: "open",
    });
  }
  return months;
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
