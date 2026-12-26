# Política propuesta de novedad editorial — issue #168

Implementación: v1.6.1 / US-409. Integración y despliegue autorizados el 26 de diciembre de 2026. La confirmación del despliegue corresponde al workflow de GitHub Actions.

## Qué se exige

La unidad de evaluación es la capacidad concreta y el cambio en el trabajo, no el nombre del producto ni la fecha de una noticia. Se exige una fecha de primera disponibilidad estrictamente posterior al día equivalente de hace dos años y no futura. A 26 de diciembre de 2026, el corte es 26 de diciembre de 2024. Las capacidades en esa fecha o anteriores quedan fuera. El código contempla años bisiestos.

El dossier `innovation` declara capacidad, fecha, alternativa previa, diferencia material, flujo anterior y posterior, madurez, acceso real, coste total, límites y experimento de aceptación. Una tabla manual, plantilla, autorespuesta o nueva versión de software antiguo no basta. CSV y hojas pueden servir como entrada o formato de intercambio si el avance acreditado hace el trabajo nuevo.

AIVisio formula el cambio de capacidad y el beneficio; AIDux explica el mecanismo, la integración y el experimento; AIJuris revisa privacidad, autorización y límites. SPM distribuye temas y autores solo entre candidatos aptos. Su cuota no convierte un consejo tradicional en investigación de frontera.

## Cómo se verifica

1. Frontier-Scout genera un dossier, sin respaldos estáticos presentados como actualidad.
2. Una llamada separada con búsqueda actúa como verificador adversarial. Recibe todo el texto, busca antecedentes anteriores al corte y comprueba la correspondencia entre afirmación, producto y aplicación.
3. La revisión conserva dos URL distintas, fechas y hechos respaldados; al menos una fuente debe ser primaria. Las URL deben estar presentes en los metadatos de búsqueda del verificador, no solo en el JSON del redactor. Dos URL del mismo proveedor permiten contrastar anuncio y especificación, pero no constituyen una réplica independiente de sus resultados.
4. Veto no compensable: afirmación respaldada, correspondencia con el texto, cambio material, pertinencia para el lector, madurez/coste honestos y prueba reproducible; sin equivalente confirmado anterior al corte ni resultado puramente ofimático. Se exige además novedad >= 0.80.
5. El jurado de utilidad evalúa todo el texto; exige tres respuestas completas y válidas y F >= 0.80. No usa una respuesta parcial reparada ni una heurística como aprobación.
6. La revisión y la aprobación se vinculan al texto mediante una huella de contenido y caducan a los siete días. Una edición requiere nueva revisión. La huella detecta cambios accidentales; no es una firma contra un mantenedor malicioso.
7. El buffer solo cuenta aprobaciones vigentes. Los borradores anteriores quedan en cuarentena; el banco curado atraviesa los mismos controles. La integración en disco repite la comprobación antes de escribir.
8. Las nuevas recetas también requieren revisión de novedad. Glosarios y mejoras de presentación del archivo son mantenimiento, no nuevos hallazgos. No se relaja la diversidad de la cola para rellenar huecos.

## Fallos, migración y observabilidad

Sin búsqueda, fuentes, respuesta válida o quórum: abstenerse. El objetivo 7/7 no obliga a publicar ni a fabricar propuestas. Una revisión caducada deja de contar; se recupera mediante un ciclo de revisión con evidencia vigente. Los artículos históricos conservan su URL y no se declaran retroactivamente innovadores.

El motor informa de integración en el árbol de trabajo, pendiente de CI, sincronización y despliegue. El workflow sustituye un informe provisional por un aviso de bloqueo cuando falla la fase técnica, editorial o la verificación. No reutiliza el borrador de `/tmp` como prueba de publicación.

## Límites de la garantía

Las fechas, correspondencia de URL, integridad del texto, caducidad, quórum y ausencia de rutas privilegiadas son comprobables por código. La evaluación semántica y la identificación de una fuente primaria siguen dependiendo del verificador. Una búsqueda no prueba ausencia universal de antecedentes. Las pruebas automáticas usan respuestas simuladas para comprobar controles, no acreditan el rendimiento de las tecnologías citadas.

Antes de activar la propuesta: ejecutar en una rama la batería completa y los linters, revisar manualmente una muestra de aceptados y rechazados con fuentes actuales, confirmar falsos positivos y negativos, y evaluar el coste adicional de las llamadas. Los ejemplos documentados en el informe de revisión son candidatos para pilotos, no excepciones precertificadas ni una lista blanca permanente.
