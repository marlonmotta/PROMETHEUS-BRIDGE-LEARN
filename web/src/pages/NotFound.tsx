import { Link } from "react-router-dom";
import Icon from "@pbl/shared/components/Icon";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-xl px-4 sm:px-6 py-24 sm:py-32 text-center">
      <p className="text-[12px] font-mono text-txt-3 tracking-[0.08em] uppercase mb-3">
        404
      </p>
      <h1 className="text-2xl sm:text-3xl font-semibold text-txt tracking-[-0.025em]">
        Página não encontrada
      </h1>
      <p className="mt-3 text-[14px] text-txt-2 leading-relaxed">
        O endereço acessado não existe ou foi movido. Você pode voltar para a
        página inicial ou abrir o aplicativo diretamente.
      </p>
      <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
        <Link to="/" className="pbl-btn-secondary h-10 px-5 text-[14px] w-full sm:w-auto">
          <Icon name="arrow-left" size={15} />
          <span>Voltar para o início</span>
        </Link>
        <Link to="/app" className="pbl-btn-primary h-10 px-5 text-[14px] w-full sm:w-auto">
          <span>Acessar Web App</span>
          <Icon name="arrow-right" size={15} />
        </Link>
      </div>
    </section>
  );
}
