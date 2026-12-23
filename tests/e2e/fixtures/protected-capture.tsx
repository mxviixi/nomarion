import ReactDOM from "react-dom/client";
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
  useNavigate,
} from "react-router-dom";
import { LifeCapture } from "../../../src/components/LifeCapture";
import type {
  CaptureCommand,
  CaptureDestination,
} from "../../../src/lib/capture";
import { NoteNavigationProvider } from "../../../src/lib/noteNavigation";
import "../../../src/styles.css";

declare global {
  interface Window {
    protectedCaptureAudit: {
      attempts: number;
      requestIds: string[];
      sameCommandReference: boolean;
    };
  }
}

window.protectedCaptureAudit = {
  attempts: 0,
  requestIds: [],
  sameCommandReference: true,
};

let firstCommand: CaptureCommand | null = null;

function supported(destination: CaptureDestination) {
  return destination === "inbox" || destination === "home-task";
}

async function failCapture(command: CaptureCommand): Promise<never> {
  const audit = window.protectedCaptureAudit;
  audit.attempts += 1;
  audit.requestIds.push(command.requestId);
  if (firstCommand === null) firstCommand = command;
  else audit.sameCommandReference &&= firstCommand === command;
  throw new Error("Synthetic uncertain response");
}

function CaptureRoute() {
  const navigate = useNavigate();
  return (
    <main>
      <LifeCapture
        submit={failCapture}
        supports={supported}
        timezone="America/Chicago"
        householdLabel="Test household"
        createRequestId={() => "11111111-1111-4111-8111-111111111111"}
        onCancel={() => navigate("/today")}
      />
      <Link to="/today">Today</Link>
    </main>
  );
}

const router = createMemoryRouter(
  [
    {
      path: "/",
      element: (
        <NoteNavigationProvider>
          <Outlet />
        </NoteNavigationProvider>
      ),
      children: [
        { path: "add", element: <CaptureRoute /> },
        {
          path: "today",
          element: (
            <main>
              <h1>Today</h1>
            </main>
          ),
        },
      ],
    },
  ],
  { initialEntries: ["/add"] },
);

ReactDOM.createRoot(document.getElementById("protected-capture-root")!).render(
  <RouterProvider router={router} />,
);
