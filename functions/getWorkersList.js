import { getDatabase } from "../configs/mongo-config.mjs";

export async function getWorkersList(req, res) {
  try {
    const database = await getDatabase();
    const workersCollection = database.collection("Users");

    const { page, docType } = req.body || req.query;

    if (page === "Workers") {
      const workers = await workersCollection
        .find({ role: { $ne: "root" } })
        .project({ password: 0 })
        .toArray();

      res.status(200).json({
        success: true,
        message: "Lista de trabajadores obtenida correctamente",
        data: workers,
      });
    } else if (page === "Documentation") {
      let filter = {
        role: { $in: ["User", "Usuario"], $ne: "root" },
      };

      if (docType === "Bill") {
        filter.service = "TCM";
      } else if (docType === "Terapia") {
        filter.service = "Terapia";
      }

      const workers = await workersCollection
        .find(filter)
        .project({
          _id: 1,
          username: 1,
        })
        .toArray();

      res.status(200).json({
        success: true,
        message: "Lista de trabajadores obtenida correctamente",
        data: workers,
      });
    } else if (page === "WorkersPayments") {
      let filter = {
        role: { $in: ["User", "Usuario", "Administrador"], $ne: "root" },
        perfil_state: "active",
      };

      const workers = await workersCollection
        .find(filter)
        .project({
          _id: 1,
          username: 1,
          name: 1,
          lastname: 1,
          can_upload_notes: 1,
          can_upload_bill: 1,
          can_upload_open: 1,
          can_upload_spr: 1,
          in_review_notes: 1,
          in_review_bill: 1,
          supervised: 1,
          role: 1,
          perfil_state: 1,
        })
        .toArray();

      res.status(200).json({
        success: true,
        message: "Lista de trabajadores activos obtenida correctamente",
        data: workers,
      });
    } else {
      res.status(400).json({
        success: false,
        message: "Página no válida especificada",
      });
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error al obtener la lista de trabajadores",
      error: error.message,
    });
  }
}
