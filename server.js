import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { loginAction } from "./functions/login.js";
import { getWorkingYears } from "./functions/getWorkingYears.js";
import { getResumesData } from "./functions/getResumesData.js";
import { changePasswordAction } from "./functions/changePassword.js";
import { getUserDataAction } from "./functions/getUserData.js";
import { getPayments } from "./functions/getPayments.js";
import { addClientPayment } from "./functions/addClientPayment.js";
import { getClientPaymentsHistory } from "./functions/getClientPaymentsHistory.js";
import { deleteClientPayment } from "./functions/deleteClientPayment.js";
import { updateClientBonus } from "./functions/updateClientBonus.js";
import { getDocumentById } from "./functions/getDocuments.js";
import { addPayment } from "./functions/addPayment.js";
import { updateWorkerPaymentBonus } from "./functions/updateWorkerPaymentBonus.js";
import { deleteWork } from "./functions/deleteWork.js";
import { getPaymentById } from "./functions/getPaymentById.js";
import { getWorkersList } from "./functions/getWorkersList.js";
import { getClosuresData } from "./functions/getClosuresData.js";
import { toggleMonthClosure } from "./functions/toggleMonthClosure.js";
import { addWorker } from "./functions/addWorker.js";
import { updateWorker } from "./functions/updateWorker.js";
import { changeWorkerState } from "./functions/changeWorkerState.js";
import { resetWorkerPassword } from "./functions/resetWorkerPassword.js";
import { getClientsList } from "./functions/getClientsList.js";
import { addClient } from "./functions/addClient.js";
import { updateClient } from "./functions/updateClient.js";
import { changeClientState } from "./functions/changeClientState.js";
import { getAgenciesList } from "./functions/getAgencieList.js";
import { addAgency } from "./functions/addAgency.js";
import { deleteAgency } from "./functions/deleteAgency.js";
import { getDocuments } from "./functions/getDocuments.js";
import { uploadDocuments } from "./functions/uploadDocuments.js";
import { updateDocument } from "./functions/updateDocument.js";
import { deleteDocument } from "./functions/deleteDocument.js";

dotenv.config();

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "https://cubanyisus21.github.io",
  "https://goupppec.org",
];

const app = express();
const PORT = process.env.BACKEND_PORT_LOCAL || 10000;

const corsOptions = {
  origin: function (origin, callback) {
    // Peticiones sin origin (Postman, curl, healthchecks de Render) se permiten
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false); // No lanzar Error: así el preflight no se rompe
    }
  },
  credentials: true,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 200,
};

// CORS debe ir antes de cualquier otro middleware y ruta
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

app.use(express.json());

app.post("/", async (req, res) => {
  const body = req.body;
  console.log(body);

  if (body.page) {
    if (body.page == "Login" || body.action == "login") {
      await loginAction(req, res);
    }
    if (body.page == "ChangePassword" || body.action == "changePassword") {
      await changePasswordAction(req, res);
    }
    if (body.page == "Home") {
      if (body.action == "getUserData") {
        await getUserDataAction(req, res);
      }
      if (body.action == "getResumesData") {
        await getResumesData(req, res);
      }
      if (body.action == "getWorkingYears") {
        await getWorkingYears(req, res);
      }
      if (body.action == "getPayments") {
        await getPayments(req, res);
      }
    }
    if (body.page == "Collections") {
      if (body.action == "getClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "getWorkingYears") {
        await getWorkingYears(req, res);
      }
      if (body.action == "addClientPayment") {
        await addClientPayment(req, res);
      }
      if (body.action == "getClientPaymentsHistory") {
        await getClientPaymentsHistory(req, res);
      }
      if (body.action == "deleteClientPayment") {
        await deleteClientPayment(req, res);
      }
      if (body.action == "getPayments") {
        await getPayments(req, res);
      }
    }
    if (body.page == "CollectionHistory") {
      if (body.action == "getClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "getWorkingYears") {
        await getWorkingYears(req, res);
      }
    }
    if (body.page == "Comparative") {
      if (body.action == "updateClientBonus") {
        await updateClientBonus(req, res);
      }
    }
    if (body.page == "WorkersPayments") {
      if (body.action == "getWorkingYears") {
        await getWorkingYears(req, res);
      }
      if (body.action == "getWorkersList") {
        await getWorkersList(req, res);
      }
      if (body.action == "getPayments") {
        await getPayments(req, res);
      }
      if (body.action == "getActiveClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "getDocuments") {
        await getDocuments(req, res);
      }
      if (body.action == "getDocumentById") {
        await getDocumentById(req, res);
      }
      if (body.action == "addPayment") {
        await addPayment(req, res);
      }
      if (body.action == "updateWorkerPaymentBonus") {
        await updateWorkerPaymentBonus(req, res);
      }
      if (body.action == "deleteWork") {
        await deleteWork(req, res);
      }
      if (body.action == "getPaymentById") {
        await getPaymentById(req, res);
      }
      if (body.action == "getClosuresData") {
        await getClosuresData(req, res);
      }
      if (body.action == "toggleMonthClosure") {
        await toggleMonthClosure(req, res);
      }
    }
    if (body.page == "Workers") {
      if (body.action == "getWorkersList") {
        await getWorkersList(req, res);
      }
      if (body.action == "addWorker") {
        await addWorker(req, res);
      }
      if (body.action == "changeWorkerState") {
        await changeWorkerState(req, res);
      }
      if (body.action == "updateWorker") {
        await updateWorker(req, res);
      }
      if (body.action == "resetWorkerPassword") {
        await resetWorkerPassword(req, res);
      }
    }
    if (body.page == "Clients") {
      if (body.action == "getClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "addClient") {
        await addClient(req, res);
      }
      if (body.action == "changeClientState") {
        await changeClientState(req, res);
      }
      if (body.action == "updateClient") {
        await updateClient(req, res);
      }
      if (body.action == "getAgenciesList") {
        await getAgenciesList(req, res);
      }
    }
    if (body.page == "Agencies") {
      if (body.action == "getAgenciesList") {
        await getAgenciesList(req, res);
      }
      if (body.action == "addAgency") {
        await addAgency(req, res);
      }
      if (body.action == "deleteAgency") {
        await deleteAgency(req, res);
      }
    }
    if (body.page == "Documentation") {
      if (body.action == "getClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "getActiveClientsList") {
        await getClientsList(req, res);
      }
      if (body.action == "getWorkingYears") {
        await getWorkingYears(req, res);
      }
      if (body.action == "getDocuments") {
        await getDocuments(req, res);
      }
      if (body.action == "updateDocument") {
        await updateDocument(req, res);
      }
      if (body.action == "getWorkersList") {
        await getWorkersList(req, res);
      }
      if (body.action == "uploadDocuments") {
        await uploadDocuments(req, res);
      }
      if (body.action == "deleteDocument") {
        await deleteDocument(req, res);
      }
    }
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
