import "./env";
import cron from "node-cron";
import { createApp } from "./app";
import { runElectionMaintenance } from "./lib/elections";
import { mailConfigured, verifyMailTransport } from "./lib/mailer";

const port = Number(process.env.API_PORT || 4000);
const app = createApp();

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  if (!mailConfigured()) {
    console.error("Mail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.");
    return;
  }
  verifyMailTransport()
    .then(() => console.log(`Mail ready for ${process.env.GMAIL_USER}`))
    .catch((error) => console.error("Mail verification failed", error));
});

cron.schedule("5 0 * * *", () => {
  runElectionMaintenance().catch((error) => console.error("Election job failed", error));
});

runElectionMaintenance().catch((error) => console.error("Election job failed", error));
