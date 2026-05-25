const fs = require('fs');

function stripExamHeader(content) {
  let result = content;
  result = result.replace(/^.*?\bAVALIAÇÃO\s+ADAPTADA\b.*$/gim, "");
  console.log("After title:", result.length);
  result = result.replace(/^Nome:\s*[_ ]+$/gim, "");
  console.log("After Nome:", result.length);
  result = result.replace(/^Professor\(a\):\s*[_ ]+[^(]*$/gim, "");
  console.log("After Professor:", result.length);
  result = result.replace(/^Turma:\s*[_ ]+.*$/gim, "");
  console.log("After Turma:", result.length);
  result = result.replace(/^Data:\s*[_/\s]+.*$/gim, "");
  console.log("After Data:", result.length);
  result = result.replace(/^Valor:\s*[_ ]+.*$/gim, "");
  console.log("After Valor:", result.length);
  result = result.replace(/^Nota:\s*[_ ]+.*$/gim, "");
  console.log("After Nota:", result.length);
  return result;
}

const aiText = `MATEMÁTICA - AVALIAÇÃO ADAPTADA

Nome: ______________________________
Professor(a): ______________________________
Turma: ____________ Data: ____/____/________
Nota: _____

E aí, guerreiro! Eu sou o Goku...
**Vamos aquecer os músculos da mente!**

1. Imagine que você...`;

stripExamHeader(aiText);
