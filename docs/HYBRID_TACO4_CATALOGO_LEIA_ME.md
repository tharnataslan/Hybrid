# Catálogo alimentar Hybrid — TACO 4ª edição
**Identificador de versão:** TACO4-2011-T1-V1

## Fonte e escopo
NEPA/UNICAMP. *Tabela Brasileira de Composição de Alimentos (TACO)*. 4ª edição revisada e ampliada. Campinas: NEPA/UNICAMP, 2011. Tabela 1, páginas impressas 26–65 (páginas 29–68 do PDF enviado).

A própria publicação autoriza a reprodução total ou parcial mediante atribuição da fonte. Manter esta referência no aplicativo e no catálogo distribuído à Skill do Claude.

O catálogo contém todos os 597 alimentos da Tabela 1, códigos originais de 1 a 597, 14 categorias e 26 variáveis de composição por 100 g da parte comestível, além dos teores de álcool especificados no rodapé para dois itens. As tabelas independentes de ácidos graxos e aminoácidos não fazem parte deste catálogo inicial. Não foram inventados nutrientes, alimentos, dados de marcas ou conversões de porções.

## Como integrar
- No protocolo v1.0, preencher catalogos.taco com "TACO4-2011-T1-V1".
- Cada alimento usa ID estável "TACO4-XXX", com três dígitos do número original, ex.: TACO4-001.
- A referência no planejamento deve ser alimento_id e quantidade_g, como já definido no protocolo.
- O campo nome é a descrição pesquisável; nome_fonte guarda a descrição extraída da tabela. Não fundir alimentos crus, cozidos, grelhados ou preparados de forma diferente.
- Usar nutrientes_por_100g para valores numéricos. A quantidade em gramas é multiplicada pelo valor da tabela e dividida por 100; não arredondar precocemente. O campo umidade_pct mantém a unidade original.
- Exibir valores_fonte quando for necessário mostrar a notação original. Conservar as notas a/b do RE e RAE, além das notas alcoólicas.
- Os símbolos Tr, NA, *, e células vazias têm valores numéricos null e ficam diferenciados em status_nutrientes. Não converter desconhecido em zero. Ao somar nutrientes, se houver valores indisponíveis, indicar total parcial ou indisponível conforme a situação; não inventar um valor.
- O carboidrato da TACO inclui fibra alimentar: não somá-la novamente ao campo de carboidrato. Energia é o valor publicado, não recalculado a partir dos macros.
- As quantidades são em parte comestível. Medidas caseiras e conversões de ml em g não foram fornecidas por este catálogo; devem exigir fonte e validação separadas.

## Controle de qualidade da extração
Os registros do PDF foram extraídos por coordenadas das células, preservando posições de colunas que continham valores em branco. Os nomes e a sequência de valores foram confrontados com extração de texto independente (Poppler). As 1.194 linhas (597 em cada metade da tabela) corresponderam sem divergência textual. A amostra de páginas foi conferida visualmente. A sequência de códigos, IDs, categorias, unidades e conversões numéricas também foi conferida.

Trata-se de uma verificação de extração e estrutura, não de reanálise laboratorial ou validação em produção. A publicação já sinaliza valores em reavaliação, e esses valores foram preservados como indisponíveis.

## Estado
- Catálogo JSON preparado e validado estruturalmente.
- Importação no Hybrid e catálogo da Skill ainda não implementados.
- Não houve alterações no repositório nem testes do aplicativo.
