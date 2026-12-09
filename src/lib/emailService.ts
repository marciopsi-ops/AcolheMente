import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";
import { sendWebhookNotification, WebhookEventPayload } from "./webhookNotifier";
import { dispatchNotificationEvent } from "./notificationRulesService";

// Beautiful corporate email template wrapper
export function wrapInEmailTemplate(contentHtml: string): string {
  // Prevent the brand name "AcolheHub" from ever breaking or hyphenating mid-word in any email client
  const protectedContent = (contentHtml || "").replace(
    /AcolheHub/g,
    '<span style="white-space: nowrap !important; word-break: keep-all !important; overflow-wrap: normal !important; hyphens: none !important; -webkit-hyphens: none !important; display: inline-block;">AcolheHub</span>'
  );

  return `
<div style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #FAF8F5; padding: 20px 10px; color: #1e352f; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2ded5; box-shadow: 0 4px 12px rgba(30, 53, 47, 0.03);">
    <!-- Header -->
    <div style="background-color: #1e352f; padding: 18px 16px; text-align: center;">
      <h2 style="color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.3; margin: 0; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; white-space: nowrap !important; word-break: keep-all !important; overflow-wrap: normal !important; hyphens: none !important; -webkit-hyphens: none !important; -ms-hyphens: none !important; display: inline-block;">AcolheHub</h2>
      <p style="color: #e8b056; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 1.2px; margin: 4px 0 0 0; white-space: nowrap !important; word-break: keep-all !important;">Saúde Mental &amp; Bem-estar</p>
    </div>
    <!-- Body -->
    <div style="padding: 28px 22px; line-height: 1.6; font-size: 14px; color: #2e443e; word-break: normal;">
      ${protectedContent}
    </div>
    <!-- Footer -->
    <div style="background-color: #f7f5f0; padding: 20px 18px; text-align: center; border-top: 1px solid #e2ded5; font-size: 11px; color: #737c76;">
      <p style="margin: 0 0 6px 0; white-space: nowrap !important; word-break: keep-all !important;"><strong>Projeto AcolheHub Saúde</strong></p>
      <p style="margin: 0 0 6px 0;">Cuidado que protege e transforma o ambiente de trabalho e de vida.</p>
      <p style="margin: 0 0 6px 0;">© 2026 Projeto AcolheHub Saúde. Todos os direitos reservados.</p>
      <p style="margin: 0; font-style: italic;">Este e-mail é gerado automaticamente em conformidade com a LGPD (Lei Geral de Proteção de Dados).</p>
    </div>
  </div>
</div>
  `;
}

// Direct email trigger helper powered by Brevo / Webhook integration (no Firestore mail queue required)
export async function triggerEmail(
  to: string,
  subject: string,
  html: string,
  text?: string,
  eventType: string = 'novo_acolhimento',
  recipientName?: string
) {
  if (!to) return { success: false, error: "E-mail de destino não informado." };

  const formattedHtml = wrapInEmailTemplate(html);
  const plainText = text || html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();

  // Send directly via configured Brevo / Webhook
  const result = await sendWebhookNotification({
    event: eventType,
    recipientEmail: to.trim(),
    recipientName: recipientName ? recipientName.trim() : to.trim(),
    title: subject,
    message: plainText,
    data: {
      subject,
      htmlContent: formattedHtml,
      contentPreview: plainText.substring(0, 250),
    },
  });

  if (result.success) {
    console.log(`[EmailService] Email successfully sent to ${to} via Brevo/Webhook: "${subject}" (Message ID: ${result.messageId || 'OK'})`);
  } else {
    console.warn(`[EmailService] Email dispatch failed for ${to} via Brevo/Webhook:`, result.error);
  }

  return result;
}

// 1. Patient Registration Email
export async function sendPatientRegistrationEmail(nome: string, email: string, telefone?: string) {
  const dispatched = await dispatchNotificationEvent({
    eventId: "novo_paciente",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nome,
    variables: { nome, email, telefone: telefone || "" },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Cadastro Recebido com Sucesso!";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Seja muito bem-vindo(a), ${nome}!</h3>
      <p>Estamos muito felizes em receber o seu cadastro no <strong>Projeto AcolheMente Saúde</strong>. Este é o primeiro passo em direção à sua jornada de autoconhecimento e cuidado emocional.</p>
      
      <div style="background-color: #fcfbf9; border: 1px solid #ebdcb9; border-radius: 16px; padding: 20px; margin: 25px 0;">
        <h4 style="margin-top: 0; color: #1e352f; font-family: 'Georgia', serif;">Próximos Passos do Acolhimento:</h4>
        <ul style="margin: 0; padding-left: 20px; font-size: 14px; color: #2e443e;">
          <li style="margin-bottom: 8px;"><strong>1. Triagem & Análise:</strong> Nossa equipe de psicólogos triadores está avaliando o seu perfil para encontrar o profissional com a abordagem mais adequada para você.</li>
          <li style="margin-bottom: 8px;"><strong>2. Proposta de Atendimento:</strong> Enviaremos por e-mail e WhatsApp uma proposta contendo o valor acessível enquadrado por sessão e a frequência.</li>
          <li><strong>3. Início das Sessões:</strong> Após o seu aceite, o psicólogo atribuído entrará em contato para agendar o primeiro atendimento.</li>
        </ul>
      </div>
      
      <p>Verifique a sua caixa de entrada e de spam regularmente. Caso tenha qualquer dúvida, nossa equipe de suporte está pronta para te auxiliar.</p>
    `;
    await triggerEmail(email, subject, html);
  }
}

// 2. Professional Lead Registration Email
export async function sendProfessionalLeadEmail(nome: string, email: string, telefone?: string) {
  const dispatched = await dispatchNotificationEvent({
    eventId: "lead_profissional",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nome,
    variables: { nome, email, telefone: telefone || "" },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Cadastro Profissional Recebido";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Olá, Dr(a). ${nome}!</h3>
      <p>Agradecemos imensamente o seu interesse em fazer parte do corpo clínico do <strong>Projeto AcolheMente Saúde</strong>. Unir forças no cuidado psicossocial e compliance de saúde mental é fundamental.</p>
      
      <p>Nossa equipe técnica e de supervisão clínica está revisando os seus dados, CRP e preferências de público informados.</p>
      
      <div style="background-color: #faf9f6; border-left: 4px solid #e8b056; padding: 15px 20px; margin: 25px 0; font-size: 14px;">
        <strong>O que acontece agora?</strong><br>
        Entraremos em contato em breve para realizar o agendamento da sua entrevista virtual e apresentação detalhada do modelo de atuação e remuneração da plataforma.
      </div>
      
      <p>Qualquer dúvida, você pode responder diretamente a este contato.</p>
    `;
    await triggerEmail(email, subject, html);
  }
}

// 3. Company Lead Registration Email
export async function sendCompanyLeadEmail(nomeContato: string, nomeEmpresa: string, email: string, telefone?: string) {
  const dispatched = await dispatchNotificationEvent({
    eventId: "lead_empresa",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nomeContato,
    variables: { nome: nomeContato, empresa: nomeEmpresa, email, telefone: telefone || "" },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Interesse de Parceria Registrado";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Olá, ${nomeContato}!</h3>
      <p>É uma honra receber o interesse da <strong>${nomeEmpresa}</strong> em ser nossa parceira corporativa no <strong>AcolheMente Saúde</strong>.</p>
      
      <p>Mapear, prevenir e gerenciar os riscos psicossociais no ambiente de trabalho é o caminho mais inteligente para estar em conformidade total com a <strong>NR1</strong> e promover um ambiente saudável e altamente produtivo.</p>
      
      <div style="background-color: #f3f9f6; border: 1px solid #d1ebd8; border-radius: 16px; padding: 20px; margin: 25px 0; font-size: 14px; color: #1b3d2b;">
        <strong>Nosso Compromisso:</strong><br>
        Um consultor de parcerias corporativas e compliance do AcolheMente está montando uma proposta ideal de acordo com a quantidade de colaboradores informada e entrará em contato em <strong>até 24 horas</strong>.
      </div>
      
      <p>Seja muito bem-vindo ao cuidado estratégico corporativo!</p>
    `;
    await triggerEmail(email, subject, html);
  }
}

// 4. Patient Proposal Accepted Confirmation (Email to Patient)
export async function sendProposalAcceptedToPatientEmail(nome: string, email: string, profissionalNome: string, telefone?: string) {
  const dispatched = await dispatchNotificationEvent({
    eventId: "proposta_aceita_paciente",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nome,
    variables: { nome, email, profissional: profissionalNome, telefone: telefone || "" },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Proposta de Atendimento Aceita!";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Tudo certo, ${nome}!</h3>
      <p>A sua proposta de atendimento no Projeto AcolheMente Saúde foi aceita por você com sucesso.</p>
      
      <p>O seu acompanhamento psicológico foi confirmado com o profissional <strong>${profissionalNome}</strong>.</p>
      
      <div style="background-color: #f3f9f6; border: 1px solid #d1ebd8; border-radius: 16px; padding: 20px; margin: 25px 0; font-size: 14px; color: #1b3d2b;">
        <strong>Próximo Passo:</strong><br>
        Fique atento(a) ao seu celular (WhatsApp) e ao seu e-mail. O profissional <strong>${profissionalNome}</strong> fará contato direto com você para realizar o agendamento da sua primeira sessão!
      </div>
      
      <p>Estamos muito animados por você iniciar essa maravilhosa jornada conosco!</p>
    `;
    await triggerEmail(email, subject, html);
  }
}

// 5. Patient Proposal Accepted Alert (Email to Assigned Professional)
export async function sendProposalAcceptedToProfessionalEmail(
  profissionalEmail: string,
  profissionalNome: string,
  pacienteNome: string,
  _pacienteEmail: string,
  _pacienteTelefone: string,
  valorSessao: string,
  frequenciaSessoes: string,
  propostaId?: string
) {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "";
  const aceiteUrl = propostaId
    ? `${origin}/?aceite_caso=${encodeURIComponent(propostaId)}`
    : `${origin}/?view=dashboard`;

  const dispatched = await dispatchNotificationEvent({
    eventId: "proposta_aceita_profissional",
    recipientEmail: profissionalEmail,
    recipientPhone: undefined, // Envio por email do profissional
    recipientName: profissionalNome,
    variables: {
      nome: pacienteNome,
      profissional: profissionalNome,
      email: "Liberado após confirmação de aceite na plataforma",
      telefone: "Liberado após confirmação de aceite na plataforma",
      valor_sessao: valorSessao,
      frequencia: frequenciaSessoes,
      link_aceite: aceiteUrl,
    },
  });

  if (!dispatched.triggerFound) {
    const subject = "Novo Caso Aguardando Seu Aceite - Projeto AcolheMente";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 20px; color: #1e352f; margin-top: 0;">Olá, Dr(a). ${profissionalNome}!</h3>
      <p>Gostaríamos de informar que o paciente <strong>${pacienteNome}</strong> revisou e <strong>ACEITOU</strong> a proposta de acompanhamento vinculada ao seu perfil no Projeto AcolheMente.</p>
      
      <div style="background-color: #faf9f6; border: 1px solid #e2ded5; border-radius: 16px; padding: 20px; margin: 25px 0;">
        <h4 style="margin-top: 0; color: #1e352f; font-family: 'Georgia', serif; font-size: 16px;">Resumo do Alinhamento Clínico:</h4>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr>
            <td style="padding: 6px 0; color: #737c76; width: 160px;"><strong>Paciente:</strong></td>
            <td style="padding: 6px 0; color: #1e352f;">${pacienteNome}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #737c76;"><strong>Valor por Sessão:</strong></td>
            <td style="padding: 6px 0; color: #1e352f;">R$ ${valorSessao}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #737c76;"><strong>Frequência:</strong></td>
            <td style="padding: 6px 0; color: #1e352f;">${frequenciaSessoes}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #737c76;"><strong>Contato do Paciente:</strong></td>
            <td style="padding: 6px 0; color: #92400e;">Protegido — liberado imediatamente após seu aceite</td>
          </tr>
        </table>
      </div>
      
      <div style="background-color: #fbf6eb; border: 1px solid #ebdcb9; border-radius: 14px; padding: 18px 20px; margin: 25px 0; font-size: 14px; color: #1e352f;">
        <strong>Confirmação de Aceite Obrigatória (Acesso Autenticado):</strong><br>
        Por governança ética e proteção de dados (LGPD/CFP), o WhatsApp e o e-mail do paciente são liberados assim que você revisar o resumo clínico e confirmar o aceite autenticado no link abaixo:
        <div style="text-align: center; margin: 20px 0 8px;">
          <a href="${aceiteUrl}" target="_blank" style="background-color: #1e352f; color: #ffffff; padding: 13px 26px; border-radius: 12px; text-decoration: none; font-weight: bold; font-size: 14px; display: inline-block;">
            Revisar Resumo e Confirmar Aceite
          </a>
        </div>
        <p style="font-size: 12px; color: #737c76; text-align: center; margin: 8px 0 0;">
          Link direto: <a href="${aceiteUrl}" style="color: #1e352f;">${aceiteUrl}</a>
        </p>
      </div>
      
      <p>Após confirmar o aceite, entre em contato com o paciente em até 24–48 horas para agendar a primeira sessão.</p>
    `;
    await triggerEmail(profissionalEmail, subject, html);
  }
}

// 6. Patient Requested Proposal Revision (Email to Patient)
export async function sendProposalRevisionRequestEmail(nome: string, email: string, telefone?: string) {
  const dispatched = await dispatchNotificationEvent({
    eventId: "revisao_proposta",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nome,
    variables: { nome, email, telefone: telefone || "" },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Solicitação de Revisão Recebida";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Olá, ${nome}!</h3>
      <p>Recebemos a sua solicitação para revisar o valor acertado ou a frequência das suas sessões do Projeto AcolheMente.</p>
      
      <p>Nossa equipe de triagem e coordenação de atendimento acessível compreende perfeitamente e fará uma análise humana do seu caso para tentar reajustar a sua proposta de modo que ela caiba em sua realidade de forma sustentável.</p>
      
      <div style="background-color: #faf9f6; border-left: 4px solid #e8b056; padding: 15px 20px; margin: 25px 0; font-size: 14px;">
        <strong>O que acontece agora?</strong><br>
        Nossa equipe entrará em contato com você via e-mail ou WhatsApp em breve para apresentar alternativas de enquadramento.
      </div>
      
      <p>Agradecemos o seu contato e sinceridade. O cuidado terapêutico deve ser viável para você!</p>
    `;
    await triggerEmail(email, subject, html);
  }
}

// 7. Automated Checkout Link Email 7 Days After Admission Date
export async function sendTrialExpiredCheckoutEmail(
  nome: string,
  email: string,
  checkoutUrl?: string,
  dataAdmissaoFmt?: string,
  telefone?: string
) {
  const finalCheckoutUrl = checkoutUrl || "https://buy.stripe.com/acolhemente";
  const dispatched = await dispatchNotificationEvent({
    eventId: "vencimento_taxa_7dias",
    recipientEmail: email,
    recipientPhone: telefone,
    recipientName: nome,
    variables: {
      nome,
      email,
      telefone: telefone || "",
      link_pagamento: finalCheckoutUrl,
      data: dataAdmissaoFmt || "",
    },
  });

  if (!dispatched.triggerFound) {
    const subject = "AcolheMente - Link para pagamento da Taxa de Uso e Intermediação da Plataforma (Vencimento 1ª Taxa)";
    const html = `
      <h3 style="font-family: 'Georgia', serif; font-size: 22px; color: #1e352f; margin-top: 0;">Olá, Dr(a). ${nome}!</h3>
      <p>Esperamos que os seus primeiros dias no <strong>Projeto AcolheMente Saúde</strong> estejam sendo muito produtivos!</p>
      
      <p>Conforme o nosso alinhamento, o prazo de 7 dias após a sua admissão (realizada em ${dataAdmissaoFmt || "sua data de ingresso"}) para realização do seu primeiro pagamento expirou.</p>
      
      <div style="background-color: #faf9f6; border: 1px solid #ebdcb9; border-radius: 16px; padding: 20px; margin: 25px 0;">
        <h4 style="margin-top: 0; color: #1e352f; font-family: 'Georgia', serif; font-size: 16px;">Manutenção do Seu Perfil & Atendimentos:</h4>
        <p style="font-size: 14px; color: #2e443e; margin-bottom: 15px;">
          Para manter a visibilidade do seu perfil no catálogo oficial, continuar recebendo encaminhamentos de pacientes e utilizar as ferramentas de gestão clínica, efetue o pagamento da sua Taxa de Uso e Intermediação da Plataforma mensal.
        </p>
        
        <div style="text-align: center; margin: 25px 0;">
          <a href="${finalCheckoutUrl}" target="_blank" style="background-color: #1e352f; color: #ffffff; padding: 14px 28px; border-radius: 50px; text-decoration: none; font-weight: bold; font-size: 15px; display: inline-block; box-shadow: 0 4px 12px rgba(30, 53, 47, 0.15);">
            💳 Efetuar Pagamento da Taxa de Uso e Intermediação da Plataforma
          </a>
        </div>
        
        <p style="font-size: 12px; color: #737c76; text-align: center; margin: 0;">
          Link direto seguro via Stripe: <a href="${finalCheckoutUrl}" style="color: #1e352f;">${finalCheckoutUrl}</a>
        </p>
      </div>
      
      <p>Qualquer dúvida ou caso necessite de suporte com seu pagamento, entre em contato com a nossa equipe de suporte.</p>
    `;
    await triggerEmail(email, subject, html, undefined, "pagamento_profissional");
  }
}

// 8. Dependent Pending RH Approval Email to RH / Empresa
export async function sendDependentPendingRhEmail(
  rhEmail: string,
  empresaNome: string,
  titularNome: string,
  dependenteNome: string,
  parentesco: string,
  dependenteCpf: string
) {
  const subject = `AcolheMente - Novo Dependente Pendente de Aprovação RH (${empresaNome})`;
  const html = `
    <h3 style="font-family: 'Georgia', serif; font-size: 20px; color: #1e352f; margin-top: 0;">Olá, Equipe de RH da ${empresaNome}!</h3>
    <p>O(a) colaborador(a) titular <strong>${titularNome}</strong> cadastrou um novo dependente para inclusão no convênio corporativo de saúde mental:</p>
    
    <div style="background-color: #f7f5f0; border: 1px solid #e2ded5; border-radius: 14px; padding: 18px; margin: 20px 0; font-size: 14px; color: #1e352f;">
      <ul style="margin: 0; padding-left: 18px;">
        <li style="margin-bottom: 6px;"><strong>Dependente:</strong> ${dependenteNome}</li>
        <li style="margin-bottom: 6px;"><strong>Parentesco:</strong> ${parentesco}</li>
        <li style="margin-bottom: 6px;"><strong>CPF do Dependente:</strong> ${dependenteCpf}</li>
        <li><strong>Status Atual:</strong> <span style="color: #b45309; font-weight: bold;">Pendente de Aprovação (Modelo 1)</span></li>
      </ul>
    </div>

    <p>Para que o dependente possa acessar a vitrine de profissionais e utilizar o benefício subsidiado, é necessário acessar o <strong>Portal do RH</strong> na aba de Colaboradores e conferir/aprovar a inclusão.</p>
  `;
  await triggerEmail(rhEmail, subject, html, undefined, "dependente_pendente_rh");
}

// 9. Dependent Approved Email to Dependent
export async function sendDependentApprovedEmail(
  dependenteEmail: string,
  dependenteNome: string,
  empresaNome: string,
  codigoAcesso: string
) {
  const linkVitrine = `${window.location.origin}/?view=acolhimento&via=corporativo&convenio=${encodeURIComponent(codigoAcesso)}`;
  const subject = `AcolheMente - Cadastro de Dependente Aprovado pelo RH! (${empresaNome})`;
  const html = `
    <h3 style="font-family: 'Georgia', serif; font-size: 20px; color: #1e352f; margin-top: 0;">Parabéns, ${dependenteNome}!</h3>
    <p>O RH da empresa <strong>${empresaNome}</strong> aprovou o seu cadastro como dependente no convênio corporativo de saúde mental do Projeto AcolheMente.</p>
    
    <div style="background-color: #f3f9f6; border: 1px solid #d1ebd8; border-radius: 14px; padding: 20px; margin: 20px 0; text-align: center;">
      <p style="margin: 0 0 15px 0; font-size: 14px; color: #1b3d2b;">Seu acesso à vitrine de psicólogos e condições subsidiadas está liberado:</p>
      <a href="${linkVitrine}" target="_blank" style="background-color: #1b3d2b; color: #ffffff; padding: 12px 24px; border-radius: 50px; text-decoration: none; font-weight: bold; font-size: 14px; display: inline-block;">
        💚 Acessar Vitrine de Atendimento
      </a>
    </div>

    <p style="font-size: 12px; color: #737c76;">Basta acessar o link acima, digitar o seu CPF e iniciar o seu acolhimento de forma 100% sigilosa.</p>
  `;
  await triggerEmail(dependenteEmail, subject, html, undefined, "dependente_aprovado");
}



