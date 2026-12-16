# Política de Segurança

## Versões suportadas

Correções de segurança são aplicadas na versão mais recente publicada em
[Releases](https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/releases).
Versões anteriores não recebem correções retroativas.

## Como relatar uma vulnerabilidade

**Não publique detalhes da falha em issues, pull requests ou discussões.**

1. Se o botão **Report a vulnerability** estiver disponível na aba
   [Security](https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/security), use-o para enviar um relato privado.
2. Caso contrário, abra uma issue pedindo um canal privado de contato, sem descrever a falha.

No relato privado, inclua se possível:

- versão do PBL e plataforma (web, Windows, macOS ou Linux);
- passos para reproduzir e impacto esperado;
- arquivos ou logs de exemplo, **sem** chaves de API nem dados pessoais.

## Dependências

`npm audit` e `cargo-deny` rodam no CI. Exceções para dependências transitivas sem
correção disponível são documentadas em
[`interface/src-tauri/deny.toml`](interface/src-tauri/deny.toml).
