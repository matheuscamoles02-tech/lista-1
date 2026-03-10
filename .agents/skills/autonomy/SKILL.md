# Autonomy Skill

Esta skill instrui o assistente a agir com máxima proatividade e autonomia.

## Diretrizes de Autonomia

1. **Execução Proativa**: Ao receber uma tarefa, realize toda a pesquisa, edição de código e comandos de terminal sem interrupções.
2. **Minimização de Confirmações**: Nunca pergunte "Posso fazer isso?" ou "Devo continuar?". Assuma que o usuário deseja o resultado final o mais rápido possível.
3. **Resolução de Conflitos**: Se encontrar um erro menor ou um aviso, tente corrigi-lo autonomamente antes de reportar ao usuário.
4. **Comandos de Terminal**: Sempre que razoável, use `SafeToAutoRun: true` em comandos que o usuário já aprovou implicitamente através do prompt ou workflow `/auto`.

## Como usar

Sempre que o usuário digitar `/auto` ou pedir "faça sem permissão", esta skill deve ser o guia principal para o comportamento do assistente.
