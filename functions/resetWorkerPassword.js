import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import bcrypt from "bcryptjs";

export async function resetWorkerPassword(req, res) {
  try {
    const { workerId, workerName } = req.body;

    if (!workerId || !workerName) {
      return res.status(400).json({
        success: false,
        message: "ID y nombre del trabajador son requeridos",
      });
    }

    const database = await getDatabase();
    const usersCollection = database.collection("Users");

    let userId;
    try {
      userId = new ObjectId(workerId);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "ID de trabajador inválido",
      });
    }

    // Verificar que el trabajador existe y obtener su username actual
    const worker = await usersCollection.findOne(
      { _id: userId },
      { projection: { username: 1 } }
    );

    if (!worker) {
      return res.status(404).json({
        success: false,
        message: "Trabajador no encontrado",
      });
    }

    // ✅ GENERAR CONTRASEÑA SEGÚN EL PATRÓN: username + "123"
    const defaultPassword = worker.username + "123";

    // ✅ ENCRIPTAR LA CONTRASEÑA (igual que en addWorker)
    const hashedPassword = await bcrypt.hash(defaultPassword, 12);

    // Actualizar la contraseña del trabajador
    const result = await usersCollection.updateOne(
      { _id: userId },
      {
        $set: {
          password: hashedPassword,
          updated_at: new Date(),
        },
      }
    );

    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: "No se pudo actualizar la contraseña del trabajador",
      });
    }

    console.log(
      `✅ Contraseña restablecida para: ${workerName} (${worker.username})`
    );
    console.log(`🔐 Nueva contraseña: ${defaultPassword}`);

    return res.status(200).json({
      success: true,
      message: `Contraseña restablecida correctamente para ${workerName}`,
      data: {
        workerId: workerId,
        workerName: workerName,
        username: worker.username,
        // No devolvemos la contraseña por seguridad
      },
    });
  } catch (error) {
    console.error("Error en resetWorkerPassword:", error);
    return res.status(500).json({
      success: false,
      message: "Error al restablecer la contraseña",
      error: error.message,
    });
  }
}
