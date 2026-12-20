# Hybrid — Biblioteca essencial de exercícios v1

## Diretriz de produto
A biblioteca reduzida contém 125 exercícios e substitui integralmente a biblioteca ampla de 329 exercícios como catálogo oficial a incorporar ao aplicativo. O catálogo amplo é apenas um registro anterior, não uma segunda biblioteca de busca. Exercícios descartados não devem aparecer em buscas, sugestões, listas, filtros nem catálogo exportado para a Skill. Não carregar o arquivo amplo no aplicativo.

A seleção privilegia exercícios comuns de academia e opções de peso corporal. Exclui movimentos especializados que exigem trenós, argolas, fitas de suspensão, landmine, entre outros, e reduz variações pouco relevantes e repetitivas. Não é uma lista de exercícios prescritos ou obrigatórios.

## Integração
Usar HYBRID_EXERCICIOS_ESSENCIAIS_V1.json, identificador de versão HYBRID-EXERCICIOS-ESSENCIAL-V1 no campo catalogos.exercicios do protocolo. Os IDs dos itens mantidos são os mesmos da biblioteca ampla; lacunas são intencionais. Não renumerar e não reutilizar IDs excluídos.

Mostrar somente nome, músculo principal e equipamento. Busca por nome, sem distinguir maiúsculas e acentos. A classificação muscular é uma convenção funcional de navegação e não uma afirmação de recrutamento exclusivo. Não acrescentar recomendações, vídeos, imagens ou instruções. Exercícios personalizados continuam opcionais e recebem IDs únicos, apenas no perfil que os criou.

A biblioteca reduzida passou por validação estrutural da seleção e de IDs únicos; não foi revisada individualmente por profissional de educação física. Alguns movimentos comuns, como pranchas, requerem duração em vez de repetições; não converter segundos em repetições. A extensão do protocolo para duração deve ser aprovada antes de importá-los como séries temporizadas.

O repositório aplicativo não foi alterado; o catálogo é o insumo para a implementação futura.
