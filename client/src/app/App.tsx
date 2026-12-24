import * as React from "react";
import { BrowserRouter } from "react-router";

import { AppRoutes } from "./Routes";
import { NotificationsProvider } from "./components/NotificationsContext";
import { TaskManagerProvider } from "./components/task-manager/TaskManagerContext";
import { DefaultLayout } from "./layout";
import { getRouterBasename } from "./utils/base-path";

import "./app.css";

const App: React.FC = () => {
  return (
    <BrowserRouter basename={getRouterBasename()} useTransitions={false}>
      <NotificationsProvider>
        <TaskManagerProvider>
          <DefaultLayout>
            <AppRoutes />
          </DefaultLayout>
        </TaskManagerProvider>
      </NotificationsProvider>
    </BrowserRouter>
  );
};

export default App;
