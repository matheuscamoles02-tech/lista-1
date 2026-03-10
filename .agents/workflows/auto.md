---
description: Modo de execução autônoma sem pedir permissão para comandos (Turbo Mode)
---

// turbo-all
1. O assistente deve analisar o prompt do usuário e planejar a execução.
2. O assistente executará todos os comandos de terminal (`run_command`) com `SafeToAutoRun: true`.
3. O assistente não deve fazer perguntas de confirmação no meio do processo, a menos que haja um erro crítico.
4. Após completar a tarefa, o assistente usará o `notify_user` para informar o resultado final.
