import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js"; // Asegúrate de que la ruta sea correcta

export async function deleteClientPayment(req, res) {
  try {
    const { paymentId, clientName } = req.body;

    // Validaciones
    if (!paymentId) {
      return res.status(400).json({
        success: false,
        message: "El ID del pago es requerido",
      });
    }

    if (!clientName) {
      return res.status(400).json({
        success: false,
        message: "El nombre del cliente es requerido",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");

    // Buscar el cliente por nombre
    const client = await clientsCollection.findOne({
      name: clientName,
    });

    if (!client) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    if (!client.client_payments || client.client_payments.length === 0) {
      return res.status(404).json({
        success: false,
        message: "El cliente no tiene pagos registrados",
      });
    }

    console.log("Buscando pago con name:", paymentId);

    // Buscar el pago por name
    const paymentToDelete = client.client_payments.find(
      (payment) => payment.name === paymentId
    );

    if (!paymentToDelete) {
      return res.status(404).json({
        success: false,
        message: "Pago no encontrado",
        details: `No se encontró ningún pago con name: ${paymentId}`,
      });
    }

    console.log("Pago a eliminar encontrado:", paymentToDelete);

    // ✅ MODIFICADO: Eliminar el pago Y establecer need_recalculate = true
    const result = await clientsCollection.updateOne(
      {
        _id: client._id,
        "client_payments.name": paymentId,
      },
      {
        $pull: {
          client_payments: { name: paymentId },
        },
        $set: {
          updated_at: new Date(),
          need_recalculate: true, // ✅ NUEVO: Establecer need_recalculate en true
        },
      }
    );

    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: "No se pudo eliminar el pago",
        details: "No se encontró el pago en la base de datos",
      });
    }

    // ✅ NUEVO: Llamar a calculateWorkPayments después de eliminar el pago
    try {
      console.log(
        `🔄 Ejecutando calculateWorkPayments para cliente: ${client._id}`
      );
      const calculationResult = await calculateWorkPayments(
        client._id.toString()
      );

      console.log("✅ calculateWorkPayments completado:", {
        success: calculationResult.success,
        newFund: calculationResult.newFund,
        needRecalculate: calculationResult.needRecalculate,
      });
    } catch (calculationError) {
      console.error("❌ Error en calculateWorkPayments:", calculationError);
      // No devolvemos error al cliente, solo logueamos el error
      // El pago ya fue eliminado exitosamente
    }

    res.status(200).json({
      success: true,
      message: "Pago eliminado exitosamente y recálculo iniciado",
      data: {
        deletedPayment: paymentToDelete,
        clientName: clientName,
        modifiedCount: result.modifiedCount,
      },
    });
  } catch (error) {
    console.error("❌ Error en deleteClientPayment:", error);

    res.status(500).json({
      success: false,
      message: "Error al eliminar el pago",
      error: error.message,
    });
  }
}
