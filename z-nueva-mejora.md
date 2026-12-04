Mejora: Sistema de rondas, votaciones y ranking familiar
1. Objetivo de la mejora
Implementar un sistema de puntuación competitiva en el juego existente, incorporando rondas de participación, votaciones entre los integrantes y un ranking acumulado.

La mejora busca transformar la dinámica actual en una competencia familiar organizada, donde cada participante tenga una oportunidad de realizar un reto por ronda y reciba una puntuación basada en la valoración de los demás participantes.

Importante: esta implementación debe integrarse sobre el proyecto actual. No se debe reconstruir la aplicación ni reemplazar funcionalidades existentes.

2. Alcance y consideraciones
Antes de realizar modificaciones:

Revisar la estructura actual del proyecto.
Identificar cómo se gestionan actualmente los participantes.
Identificar cómo funciona la ruleta de participantes.
Identificar cómo se seleccionan y ejecutan los retos.
Revisar cómo se almacena la información.
Identificar las pantallas y componentes que pueden reutilizarse.
Se debe priorizar la reutilización del código y los componentes existentes.

No modificar funcionalidades que no estén relacionadas con esta mejora.

3. Nueva funcionalidad: Sistema de rondas
3.1. Concepto de ronda
Una ronda será un ciclo completo en el que todos los participantes activos deberán haber realizado un reto.

La ronda no finaliza cuando termina una participación individual, sino cuando todos los participantes hayan pasado por la ruleta.

3.2. Funcionamiento
Se inicia una nueva ronda.
Todos los participantes activos quedan habilitados para participar.
La ruleta selecciona aleatoriamente a una persona que todavía no haya participado.
Se utiliza la funcionalidad existente para asignar un reto.
El participante realiza el reto.
Se habilita el proceso de votación.
Se calcula y registra su puntuación.
Se marca al participante como participante de la ronda.
Se habilita la siguiente selección.
Cuando todos hayan participado, la ronda se cierra.
3.3. Control de participantes
La ruleta debe excluir automáticamente a las personas que ya participaron durante la ronda actual.

No se permitirá repetir participantes hasta que comience una nueva ronda.

Al comenzar una nueva ronda, se restablecerá el estado de participación de todos los participantes activos.

4. Nueva funcionalidad: Sistema de votaciones
Después de completar cada reto, se habilitará una votación para evaluar el desempeño del participante.

4.1. Reglas de votación
Todos los participantes podrán votar.
La persona que realiza el reto no podrá votarse a sí misma.
Cada participante podrá emitir un único voto por participación.
La calificación será de 1 a 10.
Todos los votos deberán registrarse antes de cerrar la votación.
Una vez confirmada la votación, no se podrán modificar las calificaciones.
4.2. Interfaz de votación
La interfaz deberá mostrar:

Nombre de la persona que realizó el reto.
Reto realizado.
Lista de participantes habilitados para votar.
Selector de calificación del 1 al 10 para cada votante.
Indicador de votos registrados y pendientes.
Botón para confirmar y finalizar la votación.
La interfaz debe integrarse visualmente con el diseño actual de la aplicación.

5. Nueva funcionalidad: Cálculo de puntuación
La puntuación de cada participación será el promedio aritmético de las calificaciones recibidas.

Fórmula:

Puntuación = Suma de calificaciones / Número de votos válidos.

Ejemplo:


Votante	Calificación
Persona 1	9
Persona 2	8
Persona 3	10
Persona 4	7
Promedio	8,5
El participante recibirá 8,5 puntos.

Consideraciones
Conservar los decimales.
No utilizar la suma de votos como puntuación.
No incorporar bonificaciones en esta primera implementación.
Registrar cada puntuación para mantener el historial.
Evitar que una participación se contabilice más de una vez.
6. Nueva funcionalidad: Ranking acumulado
Implementar una clasificación general que muestre el rendimiento de los participantes a lo largo de todas las rondas.

6.1. Información del ranking
Cada participante deberá mostrar:

Posición en la clasificación.
Nombre.
Número de participaciones.
Puntos acumulados.
Promedio histórico por participación.
6.2. Cálculo de puntos acumulados
Los puntos acumulados serán la suma de las puntuaciones obtenidas en todas las participaciones finalizadas.

6.3. Ranking de ronda
Además del ranking general, se deberá mostrar una clasificación correspondiente a la ronda actual o recién finalizada.

Esta clasificación permitirá identificar quién obtuvo la mejor puntuación durante esa ronda.

6.4. Ordenamiento
El ranking general se ordenará de mayor a menor puntuación acumulada.

En caso de empate, se podrá utilizar el promedio histórico como criterio secundario.

7. Integración con la aplicación existente
La mejora deberá reutilizar las funcionalidades actuales.

Ruleta de participantes
Modificar su comportamiento para excluir a quienes ya participaron en la ronda actual.

Ruleta de retos
Mantener el funcionamiento existente. No es necesario reconstruirla.

Ejecución de retos
Conservar la dinámica actual e incorporar el paso de votación una vez finalizado el reto.

Pantalla principal
Incorporar la información necesaria para visualizar:

Número de ronda actual.
Participantes que ya realizaron su reto.
Participantes pendientes.
Acceso al ranking general.
Estado de la competencia.
Resultados
Incorporar la puntuación obtenida después de cada participación y actualizar automáticamente las estadísticas.

8. Gestión del estado de las rondas
Cada ronda deberá tener un estado que permita controlar su ciclo de vida:

Pendiente: todavía no ha comenzado.
En curso: hay participantes pendientes.
Finalizada: todos los participantes activos completaron su participación.
Cada participación deberá tener su propio estado:

Pendiente.
Reto en curso.
Votación pendiente.
Finalizada.
Estos estados permitirán evitar inconsistencias y controlar correctamente la navegación entre las diferentes etapas.

9. Persistencia de información
Adaptar el almacenamiento existente para conservar los datos necesarios.

Se deberán registrar:

Identificador de la ronda.
Participante seleccionado.
Reto asignado.
Votaciones recibidas.
Puntuación final.
Estado de la participación.
Fecha de realización.
Las puntuaciones históricas no deberán eliminarse cuando se inicie una nueva ronda.

Se debe utilizar el mecanismo de persistencia que ya tenga implementado el proyecto, evitando introducir una nueva infraestructura sin necesidad.

10. Reglas de negocio obligatorias
Cada participante activo debe realizar un reto por ronda.
No se puede seleccionar dos veces al mismo participante en una ronda.
La selección debe continuar siendo aleatoria.
Cada participación debe tener una votación.
Nadie puede calificarse a sí mismo.
Cada votante puede votar una sola vez por participación.
No se puede cerrar una votación con votos pendientes.
La puntuación se calcula mediante el promedio.
Las puntuaciones se acumulan entre rondas.
La ronda termina cuando todos los participantes activos hayan participado.
Al iniciar una nueva ronda se reinicia el control de participantes pendientes.
El historial de resultados debe conservarse.
11. Plan de implementación
Fase 1. Análisis del proyecto actual
Revisar la arquitectura existente.
Identificar los componentes reutilizables.
Revisar el modelo de participantes y retos.
Identificar los puntos de integración.
Determinar los cambios necesarios en el almacenamiento.
Resultado esperado: tener identificadas las modificaciones mínimas necesarias.

Fase 2. Implementación de rondas
Incorporar el concepto de ronda.
Registrar el estado de participación.
Adaptar la ruleta para excluir participantes que ya jugaron.
Detectar cuándo todos han participado.
Implementar el inicio y cierre de rondas.
Resultado esperado: completar una ronda sin repetir participantes.

Fase 3. Implementación de votaciones
Incorporar la pantalla de votación.
Registrar calificaciones individuales.
Excluir al participante evaluado de la votación.
Validar que todos los votos estén registrados.
Calcular automáticamente el promedio.
Resultado esperado: cada participación genera una puntuación válida.

Fase 4. Implementación del ranking
Registrar las puntuaciones obtenidas.
Calcular los puntos acumulados.
Crear el ranking general.
Crear el ranking por ronda.
Mostrar estadísticas individuales.
Resultado esperado: disponer de una clasificación actualizada automáticamente.

Fase 5. Integración y pruebas
Verificar que las funcionalidades anteriores sigan funcionando.
Probar una ronda completa.
Probar varias rondas consecutivas.
Comprobar que no existan participantes repetidos.
Validar los cálculos de puntuación.
Verificar la persistencia del historial.
Comprobar el comportamiento ante votaciones incompletas.
Resultado esperado: nueva funcionalidad integrada sin afectar el funcionamiento existente.

12. Criterios de aceptación
La mejora estará terminada cuando:

Se pueda iniciar una ronda con los participantes existentes.
La ruleta seleccione únicamente participantes pendientes.
Cada participante pueda realizar un reto una sola vez por ronda.
Después de cada reto se habilite la votación.
Se impida la autocalificación.
Se calcule correctamente el promedio.
Los puntos se acumulen automáticamente.
La ronda finalice cuando todos hayan participado.
Se pueda iniciar una nueva ronda sin perder resultados anteriores.
El ranking general refleje correctamente los puntos acumulados.
El ranking de cada ronda muestre sus resultados correspondientes.
Las funcionalidades originales continúen operativas.
13. Restricciones de implementación
No reconstruir la aplicación.
No cambiar innecesariamente el diseño existente.
No reemplazar la ruleta actual.
No eliminar funcionalidades existentes.
No introducir tecnologías o dependencias innecesarias.
No modificar información histórica existente.
Mantener compatibilidad con la arquitectura actual.
Implementar los cambios de forma incremental y verificable.
14. Resultado esperado
Al finalizar esta mejora, el juego existente conservará su funcionamiento original, pero incorporará un sistema competitivo completo.

La dinámica permitirá que todos los participantes realicen un reto por ronda, sean evaluados por los demás integrantes y obtengan puntos según el promedio de sus calificaciones.

Los resultados se acumularán a través de múltiples rondas y se reflejarán en un ranking general que permitirá determinar quién lidera la competencia familiar.