import React, { useState } from "react";
import { MessageCircle, HelpCircle } from "lucide-react";

interface FloatingSupportButtonProps {
  whatsappNumber?: string;
  defaultMessage?: string;
}

export const FloatingSupportButton: React.FC<FloatingSupportButtonProps> = ({
  whatsappNumber = "5511976968882", // Número oficial cadastrado em Controle
  defaultMessage = "Olá. Estou acessando a Rede AcolheMente via Beneficio Corporativo e preciso de suporte",
}) => {
  const [isHovered, setIsHovered] = useState(false);

  const cleanNumber = (whatsappNumber || "5511976968882").replace(/\D/g, "");
  const targetUrl = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(defaultMessage)}`;

  return (
    <div className="fixed bottom-6 left-6 z-50">
      <a
        href={targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className="group flex items-center gap-2.5 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-3.5 rounded-full shadow-2xl transition-all duration-300 hover:scale-105 border border-white/20 cursor-pointer"
        title="Fale com o Suporte Oficial no WhatsApp"
      >
        <div className="w-6 h-6 rounded-full flex items-center justify-center text-white shrink-0 animate-bounce">
          <MessageCircle className="w-5 h-5 fill-white text-emerald-600" />
        </div>
        
        <div
          className={`flex items-center overflow-hidden transition-all duration-300 ${
            isHovered ? "max-w-[220px] opacity-100 ml-1" : "max-w-0 opacity-0 ml-0"
          }`}
        >
          <span className="font-sans font-semibold text-xs whitespace-nowrap pr-1">
            Suporte WhatsApp
          </span>
        </div>

        {!isHovered && (
          <span className="font-sans font-bold text-xs pr-1">
            Suporte
          </span>
        )}
      </a>
    </div>
  );
};
