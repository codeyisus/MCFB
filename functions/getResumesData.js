import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function getResumesData(req, res) {
  try {
    console.log("🔍 === INICIANDO getResumesData ===");
    console.log(
      "📦 Body completo recibido:",
      JSON.stringify(req.body, null, 2)
    );

    const { year, month, page, collection, action } = req.body;

    console.log("📋 Parámetros recibidos:", { year, month });

    const database = await getDatabase();
    const resumesCollection = database.collection("Resumes");

    console.log("📊 Conectado a la base de datos, colección: Resumes");

    let query = {};
    let resumes = [];

    // CASO 1: Sin año y sin mes (todos los datos)
    if (!year && !month) {
      console.log("🔍 Caso 1: Buscando TODOS los datos (sin filtros)");
      query = {}; // Consulta vacía = todos los documentos
      resumes = await resumesCollection.find(query).toArray();
      console.log(`✅ Encontrados ${resumes.length} documentos en total`);
    }
    // CASO 2: Solo año específico (todos los meses de ese año)
    else if (year && !month) {
      console.log(`🔍 Caso 2: Buscando todos los meses del año ${year}`);

      // Validar formato del año
      if (!year.startsWith("year_")) {
        console.log("❌ Error: formato de año inválido:", year);
        return res.status(400).json({
          success: false,
          message: "Formato de año inválido. Debe ser: year_YYYY",
        });
      }

      query = { [year]: { $exists: true } };
      resumes = await resumesCollection.find(query).toArray();
      console.log(
        `✅ Encontrados ${resumes.length} documentos con el año ${year}`
      );
    }
    // CASO 3: Solo mes específico (todos los años con ese mes)
    else if (!year && month) {
      console.log(`🔍 Caso 3: Buscando el mes ${month} en todos los años`);

      // Validar formato del mes
      if (!month.startsWith("month_")) {
        console.log("❌ Error: formato de mes inválido:", month);
        return res.status(400).json({
          success: false,
          message: "Formato de mes inválido. Debe ser: month_M",
        });
      }

      // Buscar documentos que tengan el mes en cualquier año
      query = {}; // Consulta vacía para obtener todos
      const allResumes = await resumesCollection.find(query).toArray();

      // Filtrar documentos que tengan el mes específico en cualquier año
      resumes = allResumes.filter((doc) => {
        return Object.keys(doc).some((yearKey) => {
          if (yearKey.startsWith("year_")) {
            return doc[yearKey] && doc[yearKey][month] !== undefined;
          }
          return false;
        });
      });

      console.log(
        `✅ Encontrados ${resumes.length} documentos con el mes ${month} en cualquier año`
      );
    }
    // CASO 4: Año y mes específicos
    else if (year && month) {
      console.log(
        `🔍 Caso 4: Buscando datos específicos para ${year}-${month}`
      );

      // Validar formatos
      if (!year.startsWith("year_")) {
        console.log("❌ Error: formato de año inválido:", year);
        return res.status(400).json({
          success: false,
          message: "Formato de año inválido. Debe ser: year_YYYY",
        });
      }

      if (!month.startsWith("month_")) {
        console.log("❌ Error: formato de mes inválido:", month);
        return res.status(400).json({
          success: false,
          message: "Formato de mes inválido. Debe ser: month_M",
        });
      }

      query = { [year]: { $exists: true } };
      const yearResumes = await resumesCollection.find(query).toArray();

      // Filtrar documentos que tengan el mes específico
      resumes = yearResumes.filter((doc) => {
        return doc[year] && doc[year][month] !== undefined;
      });

      console.log(
        `✅ Encontrados ${resumes.length} documentos con ${year}-${month}`
      );
    }

    // Log detallado de los documentos encontrados
    if (resumes.length > 0) {
      console.log("📄 Resumen de documentos encontrados:");

      let totalMonths = 0;
      let totalYears = 0;
      const uniqueYears = new Set();
      const uniqueMonths = new Set();

      resumes.forEach((doc, index) => {
        console.log(`--- Documento ${index + 1} ---`);
        console.log("_id:", doc._id);

        // Contar años y meses disponibles
        Object.keys(doc).forEach((key) => {
          if (key.startsWith("year_")) {
            uniqueYears.add(key);
            totalYears++;
            const yearData = doc[key];
            Object.keys(yearData).forEach((monthKey) => {
              if (monthKey.startsWith("month_")) {
                uniqueMonths.add(monthKey);
                totalMonths++;
              }
            });
          }
        });

        console.log(
          `Años en documento: ${
            Object.keys(doc).filter((k) => k.startsWith("year_")).length
          }`
        );
        console.log(`Meses totales en documento: ${totalMonths}`);
      });

      console.log(`📊 Estadísticas:
        - Documentos totales: ${resumes.length}
        - Años únicos: ${uniqueYears.size}
        - Meses únicos: ${uniqueMonths.size}
        - Períodos totales (año-mes): ${totalMonths}`);
    } else {
      console.log(
        "📭 No se encontraron documentos con los criterios especificados"
      );

      // Para debugging: mostrar qué documentos existen
      if (resumes.length === 0) {
        console.log("🔎 Buscando TODOS los documentos para debugging...");
        const allDocs = await resumesCollection.find({}).limit(3).toArray();
        console.log(
          `📂 Primeros ${allDocs.length} documentos en la colección:`
        );

        allDocs.forEach((doc, index) => {
          console.log(`--- Doc ${index + 1} ---`);
          console.log("_id:", doc._id);
          const years = Object.keys(doc).filter((key) =>
            key.startsWith("year_")
          );
          console.log("Años disponibles:", years);

          years.forEach((yearKey) => {
            const months = Object.keys(doc[yearKey] || {});
            console.log(`  Meses en ${yearKey}:`, months);
          });
          console.log("-------------------");
        });
      }
    }

    // Si no hay documentos, devolver array vacío pero éxito
    if (resumes.length === 0) {
      let message = "No se encontraron datos";
      if (year && month) {
        message = `No se encontraron datos para ${year}-${month}`;
      } else if (year && !month) {
        message = `No se encontraron datos para el año ${year}`;
      } else if (!year && month) {
        message = `No se encontraron datos para el mes ${month} en ningún año`;
      } else {
        message = "No se encontraron datos en la base de datos";
      }

      console.log("📭 Enviando respuesta: array vacío -", message);
      return res.status(200).json({
        success: true,
        message: message,
        data: [],
      });
    }

    // Devolver los documentos encontrados
    console.log("📤 Enviando respuesta con datos encontrados");
    res.status(200).json({
      success: true,
      message: "Datos de resúmenes obtenidos correctamente",
      data: resumes,
    });
  } catch (error) {
    console.error("❌ Error en getResumesData:", error);
    console.error("🔍 Stack trace:", error.stack);
    res.status(500).json({
      success: false,
      message: "Error al obtener los datos de resúmenes",
      error: error.message,
    });
  }
}
