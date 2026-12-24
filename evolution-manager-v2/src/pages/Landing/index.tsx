import { ArrowRight, CalendarDays, ChevronDown, Inbox, MessageCircle, Search, Send, Users, Zap } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";

import { CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";

import "./landing.css";

const features = [
  {
    icon: Users,
    title: "Caixa de entrada da equipe",
    description: "Sua equipe acompanha as conversas do WhatsApp em um só lugar.",
  },
  {
    icon: MessageCircle,
    title: "Atendimento organizado",
    description: "Filas, departamentos e responsáveis dão clareza a cada conversa.",
  },
  {
    icon: Zap,
    title: "Automações",
    description: "Crie fluxos e respostas para cuidar das tarefas repetitivas.",
  },
  {
    icon: Inbox,
    title: "Contatos",
    description: "Encontre conversas, contatos e etiquetas com facilidade.",
  },
  {
    icon: CalendarDays,
    title: "Agendamentos",
    description: "Programe mensagens e organize os próximos passos do atendimento.",
  },
];

const conversations = [
  { initials: "MF", name: "Mariana Ferreira", preview: "Olá! Vocês têm disponibilidade ainda...", time: "10:24", active: true },
  { initials: "RS", name: "Ricardo Souza", preview: "Gostaria de mais informações sobre...", time: "09:57" },
  { initials: "AC", name: "Ana Costa", preview: "Perfeito, muito obrigada!", time: "09:41" },
  { initials: "LP", name: "Lucas Pereira", preview: "Conseguem me enviar o orçamento?", time: "Ontem" },
];

function ProductPreview() {
  return (
    <div className="landing-preview" aria-label="Prévia ilustrativa da caixa de entrada do CloudBR Chat">
      <aside className="landing-preview-sidebar">
        <img src={CLOUD_BR_CHAT_LOGO_DARK} alt="" />
        <span className="landing-preview-nav landing-preview-nav-active"><MessageCircle size={15} /> Atendimentos</span>
        <span className="landing-preview-nav"><Users size={15} /> Contatos</span>
        <span className="landing-preview-nav"><Zap size={15} /> Automações</span>
        <span className="landing-preview-nav"><CalendarDays size={15} /> Agendamentos</span>
      </aside>
      <div className="landing-preview-list">
        <div className="landing-preview-list-heading"><strong>Caixa de entrada</strong><Search size={17} /></div>
        <div className="landing-preview-tabs"><span className="selected">Todos</span><span>Em atendimento</span><span>Aguardando</span></div>
        <div className="landing-preview-conversations">
          {conversations.map((conversation) => (
            <div className={`landing-preview-conversation${conversation.active ? " active" : ""}`} key={conversation.initials}>
              <span className="landing-preview-avatar">{conversation.initials}</span>
              <span className="landing-preview-person"><strong>{conversation.name}</strong><small>{conversation.preview}</small></span>
              <small className="landing-preview-time">{conversation.time}</small>
            </div>
          ))}
        </div>
      </div>
      <div className="landing-preview-chat">
        <div className="landing-preview-chat-head"><span className="landing-preview-avatar">MF</span><span><strong>Mariana Ferreira</strong><small><i /> Em atendimento</small></span><ChevronDown size={16} /></div>
        <div className="landing-preview-messages"><p>Olá! Vocês têm disponibilidade ainda para atendimento esta semana?</p><p>Olá, Mariana! Temos sim. Qual seria o melhor dia e horário para você?</p><p>Pode ser na quinta-feira, à tarde?</p></div>
        <div className="landing-preview-compose"><span>Digite uma mensagem...</span><Send size={15} /></div>
      </div>
    </div>
  );
}

export default function Landing() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "CloudBR Chat | Atendimento mais simples pelo WhatsApp";
    return () => { document.title = previousTitle; };
  }, []);

  return (
    <div className="landing-page">
      <header className="landing-header">
        <a className="landing-brand" href="#inicio" aria-label="CloudBR Chat, início"><img src={CLOUD_BR_CHAT_LOGO_DARK} alt="CloudBR Chat" /></a>
        <nav aria-label="Navegação principal"><a href="#funcionalidades">Funcionalidades</a><a href="#como-funciona">Como funciona</a><Link className="landing-login" to="/manager/login">Entrar</Link></nav>
      </header>

      <main>
        <section className="landing-hero" id="inicio">
          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <h1>Atenda melhor.<br />Trabalhe com<br /><em>mais leveza.</em></h1>
              <p>Reúna conversas, equipes e rotinas de atendimento em um só lugar, com o WhatsApp da sua empresa.</p>
              <a className="landing-primary" href="#funcionalidades">Conhecer a plataforma <ArrowRight size={20} /></a>
            </div>
            <ProductPreview />
          </div>
        </section>

        <section className="landing-features" id="funcionalidades">
          <div className="landing-features-inner">
            <h2>Tudo o que você precisa para um atendimento mais simples e eficiente.</h2>
            <div className="landing-feature-list">
              {features.map(({ icon: Icon, title, description }) => (
                <article className="landing-feature" key={title}>
                  <span className="landing-feature-icon"><Icon size={25} strokeWidth={1.9} /></span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-how" id="como-funciona">
          <div className="landing-how-inner">
            <h2>Como funciona</h2>
            <p className="landing-how-intro">Do primeiro contato à rotina da equipe, tudo em um só lugar.</p>
            <div className="landing-steps">
              <article><span>1</span><h3>Conecte o WhatsApp</h3><p>Vincule o número da sua empresa à plataforma.</p></article>
              <article><span>2</span><h3>Organize sua equipe</h3><p>Configure departamentos e responsáveis pelo atendimento.</p></article>
              <article><span>3</span><h3>Atenda com mais fluxo</h3><p>Acompanhe conversas, automatize rotinas e mantenha o contexto.</p></article>
            </div>
            <div className="landing-cta">
              <div><h2>Pronto para transformar o seu atendimento?</h2><p>Converse com a equipe CloudBR e descubra como começar.</p></div>
              <a href="mailto:admin@cloudbr.app?subject=Quero%20conhecer%20o%20CloudBR%20Chat">Solicitar acesso <ArrowRight size={20} /></a>
            </div>
          </div>
        </section>
      </main>
      <footer className="landing-footer"><span>CloudBR Chat</span><a href="mailto:admin@cloudbr.app">admin@cloudbr.app</a></footer>
    </div>
  );
}
