import { createBrowserRouter } from "react-router-dom";

import ProtectedRoute from "@/components/providers/protected-route";
import PublicRoute from "@/components/providers/public-route";

import { InstanceLayout } from "@/layout/InstanceLayout";
import { MainLayout } from "@/layout/MainLayout";

import Dashboard from "@/pages/Dashboard";
import { DeskPage } from "@/pages/instance/Desk";
import { CloudbrCallBoundary } from "@/pages/instance/Chat/calls";
import { Chat } from "@/pages/instance/Chat";
import { Automation } from "@/pages/instance/Automation";
import { Charges } from "@/pages/instance/Charges";
import { Chatwoot } from "@/pages/instance/Chatwoot";
import { DashboardInstance } from "@/pages/instance/DashboardInstance";
import { Dify } from "@/pages/instance/Dify";
import { EmbedChat } from "@/pages/instance/EmbedChat";
import { Evoai } from "@/pages/instance/Evoai";
import { EvolutionBot } from "@/pages/instance/EvolutionBot";
import { Flowise } from "@/pages/instance/Flowise";
import { N8n } from "@/pages/instance/N8n";
import { Openai } from "@/pages/instance/Openai";
import { Proxy } from "@/pages/instance/Proxy";
import { OfficeHours } from "@/pages/instance/OfficeHours";
import { Rabbitmq } from "@/pages/instance/Rabbitmq";
import { Settings } from "@/pages/instance/Settings";
import { Sqs } from "@/pages/instance/Sqs";
import { Typebot } from "@/pages/instance/Typebot";
import { Webhook } from "@/pages/instance/Webhook";
import { Websocket } from "@/pages/instance/Websocket";
import LicenseCallback from "@/pages/Login/LicenseCallback";
import Login from "@/pages/Login";
import Landing from "@/pages/Landing";
import PaymentPix from "@/pages/PaymentPix";
import Companies from "@/pages/Companies";
import Documentation from "@/pages/Documentation";
import Portal from "@/pages/instance/Portal";
import PublicPortal from "@/pages/PublicPortal";
import ChatForms from "@/pages/instance/ChatForms";
import PublicChatForm from "@/pages/PublicChatForm";
import FilesAndMedia from "@/pages/instance/FilesAndMedia";
import ContactLabels from "@/pages/instance/Labels";
import BulkMessaging from "@/pages/instance/BulkMessaging";
import ContactStatuses from "@/pages/instance/Statuses";
import Contacts from "@/pages/instance/Contacts";

const router = createBrowserRouter([{ element: <CloudbrCallBoundary />, children: [
  {
    path: "/",
    element: <Landing />,
  },
  {
    path: "/manager",
    element: (
      <ProtectedRoute>
        <MainLayout>
          <Dashboard />
        </MainLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/payment/:token",
    element: <PaymentPix />,
  },
  {
    path: "/manager/portal/:portalId",
    element: <PublicPortal />,
  },
  {
    path: "/manager/form/:inviteId",
    element: <PublicChatForm />,
  },
  {
    path: "/manager/payment/:instanceId/:id",
    element: <PaymentPix />,
  },
  {
    path: "/manager/login",
    element: (
      <PublicRoute>
        <Login />
      </PublicRoute>
    ),
  },
  {
    path: "/manager/license/callback",
    element: <LicenseCallback />,
  },
  {
    path: "/manager/companies",
    element: (
      <ProtectedRoute>
        <MainLayout>
          <Companies />
        </MainLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/docs",
    element: <Documentation />,
  },
  {
    path: "/manager/",
    element: (
      <ProtectedRoute>
        <MainLayout>
          <Dashboard />
        </MainLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/dashboard",
    element: (
      <ProtectedRoute>
        <InstanceLayout>
          <DashboardInstance />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/chat",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <Chat />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/desk",
    element: <ProtectedRoute feature="chat"><InstanceLayout><DeskPage /></InstanceLayout></ProtectedRoute>,
  },
  {
    path: "/manager/instance/:instanceId/automation",
    element: <ProtectedRoute feature="automation"><InstanceLayout><Automation /></InstanceLayout></ProtectedRoute>,
  },
  {
    path: "/manager/instance/:instanceId/contacts",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <Contacts />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/statuses",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <ContactStatuses />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/files",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <FilesAndMedia />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/forms",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <ChatForms />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/portal",
    element: <ProtectedRoute feature="chat"><InstanceLayout><Portal /></InstanceLayout></ProtectedRoute>,
  },
  {
    path: "/manager/instance/:instanceId/labels",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <ContactLabels />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/bulk-messaging",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <BulkMessaging />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/chat/:remoteJid",
    element: (
      <ProtectedRoute feature="chat">
        <InstanceLayout>
          <Chat />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/settings",
    element: (
      <ProtectedRoute feature="settings">
        <InstanceLayout>
          <Settings />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/charges",
    element: (
      <ProtectedRoute feature="charges">
        <InstanceLayout>
          <Charges />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/openai",
    element: (
      <ProtectedRoute feature="openai">
        <InstanceLayout>
          <Openai />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/openai/:botId",
    element: (
      <ProtectedRoute feature="openai">
        <InstanceLayout>
          <Openai />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/webhook",
    element: (
      <ProtectedRoute feature="webhook">
        <InstanceLayout>
          <Webhook />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/websocket",
    element: (
      <ProtectedRoute feature="websocket">
        <InstanceLayout>
          <Websocket />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/rabbitmq",
    element: (
      <ProtectedRoute feature="rabbitmq">
        <InstanceLayout>
          <Rabbitmq />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/sqs",
    element: (
      <ProtectedRoute feature="sqs">
        <InstanceLayout>
          <Sqs />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/chatwoot",
    element: (
      <ProtectedRoute feature="chatwoot">
        <InstanceLayout>
          <Chatwoot />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/typebot",
    element: (
      <ProtectedRoute feature="typebot">
        <InstanceLayout>
          <Typebot />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/typebot/:typebotId",
    element: (
      <ProtectedRoute feature="typebot">
        <InstanceLayout>
          <Typebot />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/dify",
    element: (
      <ProtectedRoute feature="dify">
        <InstanceLayout>
          <Dify />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/dify/:difyId",
    element: (
      <ProtectedRoute feature="dify">
        <InstanceLayout>
          <Dify />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/n8n",
    element: (
      <ProtectedRoute feature="n8n">
        <InstanceLayout>
          <N8n />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/n8n/:n8nId",
    element: (
      <ProtectedRoute feature="n8n">
        <InstanceLayout>
          <N8n />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/evoai",
    element: (
      <ProtectedRoute feature="evoai">
        <InstanceLayout>
          <Evoai />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/evoai/:evoaiId",
    element: (
      <ProtectedRoute feature="evoai">
        <InstanceLayout>
          <Evoai />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/evolutionBot",
    element: (
      <ProtectedRoute feature="evolutionBot">
        <InstanceLayout>
          <EvolutionBot />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/evolutionBot/:evolutionBotId",
    element: (
      <ProtectedRoute feature="evolutionBot">
        <InstanceLayout>
          <EvolutionBot />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/flowise",
    element: (
      <ProtectedRoute feature="flowise">
        <InstanceLayout>
          <Flowise />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/flowise/:flowiseId",
    element: (
      <ProtectedRoute feature="flowise">
        <InstanceLayout>
          <Flowise />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/proxy",
    element: (
      <ProtectedRoute feature="proxy">
        <InstanceLayout>
          <Proxy />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/instance/:instanceId/office-hours",
    element: (
      <ProtectedRoute feature="officeHours">
        <InstanceLayout>
          <OfficeHours />
        </InstanceLayout>
      </ProtectedRoute>
    ),
  },
  {
    path: "/manager/embed-chat",
    element: <EmbedChat />,
  },
  {
    path: "/manager/embed-chat/:remoteJid",
    element: <EmbedChat />,
  },
]}]);

export default router;
