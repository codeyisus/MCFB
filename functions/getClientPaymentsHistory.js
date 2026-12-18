import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function getClientPaymentsHistory(req, res) {
  try {
    const { filters } = req.body;
    const { year, month } = filters || {};

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");

    // Construir el query base para clientes con pagos
    let query = {
      client_payments: {
        $exists: true,
        $ne: [],
        $not: { $size: 0 },
      },
    };

    // Obtener todos los clientes que tengan pagos
    const clientsWithPayments = await clientsCollection.find(query).toArray();

    // Si no hay clientes con pagos, devolver array vacío
    if (!clientsWithPayments || clientsWithPayments.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No se encontraron clientes con pagos registrados",
        data: [],
      });
    }

    // Procesar y filtrar los pagos según los filtros
    const processedData = clientsWithPayments
      .map((client) => {
        let filteredPayments = client.client_payments || [];

        // Aplicar filtros de fecha si están presentes
        if (year || month) {
          filteredPayments = filteredPayments.filter((payment) => {
            const paymentDate = new Date(payment.date);
            const paymentYear = paymentDate.getFullYear().toString();
            const paymentMonth = String(paymentDate.getMonth() + 1).padStart(
              2,
              "0"
            );

            let matchesYear = true;
            let matchesMonth = true;

            if (year && year !== "") {
              matchesYear = paymentYear === year;
            }

            if (month && month !== "") {
              matchesMonth = paymentMonth === month;
            }

            return matchesYear && matchesMonth;
          });
        }

        // Solo incluir el cliente si tiene pagos después del filtrado
        if (filteredPayments.length === 0) {
          return null;
        }

        return {
          _id: client._id,
          name: client.name,
          area: client.area || "",
          client_payments: filteredPayments.map((payment) => ({
            _id: payment._id || `${client._id}-${payment.name}`,
            name: payment.name,
            amount: payment.amount,
            date: payment.date,
            created_at: payment.created_at,
          })),
        };
      })
      .filter((client) => client !== null); // Remover clientes sin pagos después del filtrado

    // Ordenar por nombre del cliente
    processedData.sort((a, b) =>
      a.name.localeCompare(b.name, "es", { sensitivity: "base" })
    );

    res.status(200).json({
      success: true,
      message: "Historial de pagos obtenido exitosamente",
      data: processedData,
      count: processedData.length,
      totalClientsWithPayments: processedData.length,
      filtersApplied: {
        year: year || "Todos",
        month: month || "Todos",
      },
    });
  } catch (error) {
    console.error("❌ Error en getClientPaymentsHistory:", error);

    res.status(500).json({
      success: false,
      message: "Error al obtener el historial de pagos",
      error: error.message,
    });
  }
}
