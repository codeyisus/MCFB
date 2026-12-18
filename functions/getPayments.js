import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function getPayments(req, res) {
  try {
    const database = await getDatabase();
    const paymentsCollection = database.collection("Workers_Payments");
    const idListCollection = database.collection("ID_List");

    const { year, month, worker } = req.body;

    console.log("📋 Parámetros recibidos en getPayments:", {
      year,
      month,
      worker,
    });

    if (month !== undefined && typeof month !== "string") {
      return res.status(400).json({
        success: false,
        message: "El mes debe ser un string",
      });
    }

    // Buscar en ID_List los documentos
    const idListFilter = { collection_name: "Workers_Payments" };
    const idListDoc = await idListCollection.findOne(idListFilter);

    console.log(
      "📊 Estructura de ID_List encontrada:",
      idListDoc ? "Sí" : "No"
    );

    if (!idListDoc || !idListDoc.ids) {
      console.log("📭 No se encontró ID_List o no tiene estructura de ids");
      return res.status(200).json({
        success: true,
        message: "No se encontraron pagos",
        data: [],
      });
    }

    // Mostrar estructura de ID_List para debugging
    console.log(
      "🔍 Estructura de años en ID_List:",
      Object.keys(idListDoc.ids)
    );
    if (year && year !== "") {
      const yearKey = `year_${year}`;
      console.log(
        `🔍 Estructura de meses en ${yearKey}:`,
        idListDoc.ids[yearKey]
          ? Object.keys(idListDoc.ids[yearKey])
          : "No encontrado"
      );
    }

    let paymentIds = [];
    let query = {};
    let useFallback = false;

    // CASO 1: Año vacío y mes vacío (todos los pagos)
    if (
      (year === "" || year === undefined) &&
      (month === "" || month === undefined)
    ) {
      console.log(
        "🔍 Caso 1: Buscando TODOS los pagos (sin filtros de año y mes)"
      );

      // Recopilar todos los IDs de todos los años y meses
      Object.keys(idListDoc.ids).forEach((yearKey) => {
        if (yearKey.startsWith("year_")) {
          const yearData = idListDoc.ids[yearKey];
          Object.keys(yearData).forEach((monthKey) => {
            if (monthKey.startsWith("month_") && yearData[monthKey]?.ids) {
              paymentIds = paymentIds.concat(yearData[monthKey].ids);
            }
          });
        }
      });
      useFallback = true; // Para caso 1, si no hay IDs, buscar en toda la colección
    }
    // CASO 2: Año específico, mes vacío (todos los meses de ese año)
    else if (year && year !== "" && (month === "" || month === undefined)) {
      console.log(`🔍 Caso 2: Buscando todos los meses del año ${year}`);

      const yearKey = `year_${year}`;
      const yearData = idListDoc.ids[yearKey];

      if (yearData) {
        Object.keys(yearData).forEach((monthKey) => {
          if (monthKey.startsWith("month_") && yearData[monthKey]?.ids) {
            paymentIds = paymentIds.concat(yearData[monthKey].ids);
          }
        });
        console.log(
          `📊 IDs encontrados para año ${year}: ${paymentIds.length}`
        );
      } else {
        console.log(`❌ No se encontró el año ${year} en ID_List`);
      }
      // Para caso 2, NO usar fallback - si no hay IDs, devolver vacío
    }
    // CASO 3: Año y mes específicos
    else if (year && year !== "" && month && month !== "") {
      console.log(
        `🔍 Caso 3: Buscando pagos específicos para ${year}-${month}`
      );

      const yearKey = `year_${year}`;
      const monthKey = `month_${month.padStart(2, "0")}`;

      console.log(`🔍 Buscando en: ${yearKey}.${monthKey}`);

      paymentIds = idListDoc.ids[yearKey]?.[monthKey]?.ids || [];

      console.log(`📊 IDs encontrados: ${paymentIds.length}`);

      // Si no encontramos IDs, intentar con el formato sin padding
      if (paymentIds.length === 0) {
        const monthKeyNoPad = `month_${parseInt(month)}`; // month_1 en lugar de month_01
        console.log(
          `🔍 Intentando formato alternativo: ${yearKey}.${monthKeyNoPad}`
        );
        paymentIds = idListDoc.ids[yearKey]?.[monthKeyNoPad]?.ids || [];
        console.log(
          `📊 IDs encontrados con formato alternativo: ${paymentIds.length}`
        );
      }
      // Para caso 3, NO usar fallback - si no hay IDs, devolver vacío
    }
    // CASO 4: Solo mes específico, año vacío (menos común)
    else if ((year === "" || year === undefined) && month && month !== "") {
      console.log(`🔍 Caso 4: Buscando mes ${month} en todos los años`);

      Object.keys(idListDoc.ids).forEach((yearKey) => {
        if (yearKey.startsWith("year_")) {
          const monthKey = `month_${month.padStart(2, "0")}`;
          const monthKeyNoPad = `month_${parseInt(month)}`;

          const monthData =
            idListDoc.ids[yearKey][monthKey] ||
            idListDoc.ids[yearKey][monthKeyNoPad];
          if (monthData?.ids) {
            paymentIds = paymentIds.concat(monthData.ids);
          }
        }
      });
      // Para caso 4, NO usar fallback - si no hay IDs, devolver vacío
    }

    console.log(`📊 Total de IDs encontrados: ${paymentIds.length}`);

    let payments = [];

    // Solo buscar en la base de datos si tenemos IDs o si es el caso 1 (sin filtros)
    if (paymentIds.length > 0) {
      // Convertir los string IDs a ObjectId
      const objectIds = paymentIds
        .map((id) => {
          try {
            return new ObjectId(id);
          } catch (error) {
            console.error(`❌ ID inválido: ${id}`, error);
            return null;
          }
        })
        .filter((id) => id !== null);

      console.log(`✅ IDs válidos para buscar: ${objectIds.length}`);

      if (objectIds.length > 0) {
        query = { _id: { $in: objectIds } };

        // Aplicar filtro de trabajador si se especifica
        if (worker && worker !== "") {
          query.worker = worker;
        }

        console.log(
          "🔍 Query final para pagos:",
          JSON.stringify(query, null, 2)
        );

        // Buscar los documentos
        payments = await paymentsCollection.find(query).toArray();
      }
    } else if (useFallback) {
      // Solo para caso 1 (sin filtros) hacemos fallback a buscar toda la colección
      console.log(
        "⚠️ No se encontraron IDs en ID_List, buscando en toda la colección..."
      );

      query = {};

      // Aplicar filtro de trabajador si se especifica
      if (worker && worker !== "") {
        query.worker = worker;
      }

      payments = await paymentsCollection.find(query).toArray();
    }
    // Para otros casos (2, 3, 4) si no hay IDs, payments permanece como array vacío

    console.log(`✅ Pagos encontrados en la colección: ${payments.length}`);

    // Generar mensaje descriptivo
    let message = "Pagos obtenidos exitosamente";
    if (payments.length === 0) {
      if (year && year !== "" && month && month !== "") {
        message = `No se encontraron pagos para ${year}-${month}`;
      } else if (year && year !== "" && (month === "" || month === undefined)) {
        message = `No se encontraron pagos para el año ${year}`;
      } else if ((year === "" || year === undefined) && month && month !== "") {
        message = `No se encontraron pagos para el mes ${month}`;
      } else {
        message = "No se encontraron pagos";
      }
    } else {
      if (year && year !== "" && month && month !== "") {
        message = `Pagos de ${year}-${month} obtenidos exitosamente`;
      } else if (year && year !== "" && (month === "" || month === undefined)) {
        message = `Pagos del año ${year} obtenidos exitosamente`;
      } else if ((year === "" || year === undefined) && month && month !== "") {
        message = `Pagos del mes ${month} obtenidos exitosamente`;
      } else {
        message = "Todos los pagos obtenidos exitosamente";
      }
    }

    res.status(200).json({
      success: true,
      message: message,
      data: payments,
    });
  } catch (error) {
    console.error("❌ Error en getPayments:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener los pagos",
      error: error.message,
    });
  }
}
