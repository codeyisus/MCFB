import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
export async function getPaymentById(req, res) {
  try {
    const { paymentId } = req.body;

    if (!paymentId) {
      return res.status(400).json({
        success: false,
        message: "paymentId es requerido",
      });
    }

    const database = await getDatabase();
    const paymentsCollection = database.collection("Workers_Payments");

    const payment = await paymentsCollection.findOne({
      _id: new ObjectId(paymentId),
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Pago no encontrado",
      });
    }

    return res.status(200).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    console.error("❌ Error en getPaymentById:", error);
    return res.status(500).json({
      success: false,
      message: `Error al obtener el pago: ${error.message}`,
    });
  }
}
