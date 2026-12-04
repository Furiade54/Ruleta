# Mejora: Sistema de rondas, votaciones y ranking familiar

Versión 1.2 · Plan revisado para integrarse sobre la implementación actual (v1.0 del juego).

Cambios de la v1.2: se resuelven las contradicciones de elegibilidad y cierre de ronda, se separa `isActive` de `connectionStatus`, se excluyen los retos saltados y las anulaciones del ranking competitivo, se refuerza la integridad de `Vote` en el servidor y se añaden escenarios de prueba de extremo a extremo.

---

## 1. Objetivo

Incorporar un sistema competitivo al juego existente: cada participante elegible realiza o consume un turno por ronda, los demás lo califican de 1 a 10 y las puntuaciones se acumulan en un ranking general y otro por ronda.

La mejora se construye sobre el motor, el modelo de datos y las pantallas actuales. No se reconstruye la aplicación ni se reemplazan funcionalidades.

---

## 2. Alcance y no alcance

**Incluye**
- Ronda como ciclo de participación: cada elegible realiza o consume exactamente un turno por ronda.
- Elegibilidad congelada al inicio de cada ronda y consumo único por ronda.
- Votación por participación con promedio y puntaje persistido.
- Ranking de ronda y ranking acumulado, solo con participaciones puntuables.
- Integración en panel del organizador, celular del participante y pantalla del TV.
- Historial consultable de votos, puntajes, retos saltados y anulaciones.

**No incluye (en esta versión)**
- Bonificaciones, pesos por categoría de reto o comodines.
- Edición de votos ya registrados.
- Varias sesiones simultáneas por organizador.
- Recalcular ranking de sesiones antiguas creadas antes de esta mejora.
- Exportación de resultados a PDF/Excel.
- Mejoras de espectáculo (podio animado, ceremonia de ronda, historial individual evolucionado): quedan previstas en la sección 18, no implementadas aquí.

---

## 3. Estado actual y puntos de integración

Ya existe y se reutiliza:

| Elemento | Estado actual | Uso en esta mejora |
|---|---|---|
| Rondas | `Session.totalRounds`, `Session.currentRound`, `TurnActivation.roundNumber` | Base del ciclo de ronda |
| Elegibilidad | `rules.isEligible`: en `roundEligibleIdsJson`, activo y sin activación terminal (`COMPLETED`/`SKIPPED`/`CANCELLED`) ni asignación consumida en la ronda actual | Evita repetir participantes; se añade el roster congelado por ronda |
| Turnos | Cola circular `Turn` + `TurnActivation` por vuelta | Define cuándo cierra la ronda |
| Ruleta de participantes | `reduce(SPIN_PARTICIPANTS)` con RNG inyectable | Selección aleatoria entre pendientes |
| Ruleta de retos | `reduce(SPIN_CHALLENGE)` | Sin cambios funcionales |
| Resolución | `challenge:resolve` (`COMPLETED`/`SKIPPED`/`REASSIGN`) | `COMPLETED` pasa a votación; `SKIPPED` cierra sin votar |
| Snapshots | `state:sync` con `SessionSnapshot` | Se amplía con votación y ranking |
| Idempotencia | `GameOperation(sessionId, operationId)` | Igual para cerrar votación y anular |
| Pantallas | `Admin`, `Participant`, `Display` | Se amplían, no se rehacen |

Puntos de integración concretos:
- `server/src/game/engine.ts`, `rules.ts`, `types.ts`
- `server/src/services/gameService.ts`, `gameSnapshot.ts`
- `server/src/sockets/sessionSocket.ts`
- `shared/src/domain.ts`, `events.ts`
- `client/src/pages/{Admin,Participant,Display}.tsx`
- `server/prisma/schema.prisma`

### 3.1 Verificación previa obligatoria

Antes de modificar código, contrastar este documento con el repositorio real:
- Confirmar nombres, firmas y estados en `engine.ts`, `rules.ts` y `types.ts`.
- Confirmar fases y campos en `domain.ts` y `prisma/schema.prisma`.
- Confirmar eventos y manejadores en `events.ts` y `sessionSocket.ts`.
- Confirmar rutas y componentes de `Admin`, `Participant` y `Display`.
- Confirmar que `hasResolvedAssignmentInCurrentRound` incluye `ANNULLED`; hoy solo considera `COMPLETED` y `SKIPPED` en [rules.ts](file:///c:/Users/SoporteIST/Desktop/MariaPaz/server/src/game/rules.ts#L3), lo que permitiría repetir a un participante anulado.
- Confirmar dónde se reinicia la elegibilidad al cambiar de ronda para escribir allí `roundEligibleIdsJson`.
- Si algo difiere, actualizar este plan antes de implementar.

---

## 4. Rondas

### 4.1 Definición
Una ronda es un ciclo en el que cada participante elegible realiza o consume exactamente un turno. La elegibilidad se determina al iniciar la ronda con los participantes activos en ese instante (`isActive = true`) y queda congelada durante toda la ronda.

Consecuencias de congelar el roster:
- Quien no estaba activo al iniciar la ronda no entra en la ronda en curso, aunque se active después; entra en la siguiente.
- Quien se desactive durante la ronda sigue perteneciendo a ella y conserva su turno.
- Los turnos de quien permanezca inactivo se omiten al llegar su momento: la activación se marca `SKIPPED`, sin reto ni votación, y consumen la participación de la ronda.

La ronda se cierra cuando todos sus elegibles consumieron su participación, por `COMPLETED`, `SKIPPED` o `ANNULLED`. La implementación actual ya garantiza el consumo único porque:
1. La ruleta excluye al titular del turno y a quienes ya resolvieron en la ronda.
2. Cada selección consume a un participante distinto.
3. Al agotarse los elegibles, el último pendiente recibe el reto de forma directa.

### 4.2 Inicio y cierre
- Al iniciar la partida: `currentRound = 1`, se escribe `roundEligibleIdsJson` con los activos y todos quedan elegibles.
- Al iniciar cada ronda: se recalcula y persiste `roundEligibleIdsJson` con los activos de ese instante.
- Al cerrarse la ronda (ver 4.4):
  - Si `currentRound < totalRounds`: `currentRound += 1`, se recalcula la elegibilidad y se activa el primer turno de la nueva ronda.
  - Si `currentRound === totalRounds`: la sesión pasa a `FINISHED` con el ranking final.
- Cada cambio de ronda emite el evento `round:started` y actualiza el snapshot.

### 4.3 Reglas y casos límite
- La lista de turnos se fija al iniciar la partida; no se inscriben participantes nuevos después.
- Un participante desactivado antes de su turno conserva su turno. Si el turno llega mientras está inactivo, se registra una activación `SKIPPED` (sin reto ni votación) y la participación queda consumida.
- Si se reactiva durante la misma ronda y su turno aún no llegó, puede participar con normalidad.
- Si se reactiva durante la misma ronda después de que su turno ya fue saltado, no vuelve a participar en esa ronda: su participación ya está consumida y es elegible de nuevo en la siguiente.
- Si estuvo inactivo al iniciar la ronda y se reactiva a mitad de ella, no entra en la ronda en curso: su elegibilidad se recalcula al iniciar la siguiente.
- Si se desactiva al participante en curso antes de votar, su participación se anula (ver 5.6) y el turno avanza.
- Toda participación consumida (`COMPLETED`, `SKIPPED` o `ANNULLED`) impide volver a ser elegible en la ronda actual.
- Si no quedan elegibles pendientes, se aplica la condición única de cierre (4.4); si no queda ningún participante activo, la sesión finaliza.

### 4.4 Condición única de cierre de ronda
El cierre se decide en un solo punto del motor:

> No existen participantes elegibles de la ronda actual pendientes de completar, saltar o consumir su participación.

La comprobación se ejecuta después de cada acción que altere el estado de la ronda: cerrar votación, saltar un reto, anular una participación, desactivar un participante, reactivar un participante y avanzar un turno. Ninguna acción implementa su propia lógica de cierre.

- Implementación prevista: `evaluateRoundCompletion()` en `engine.ts`, invocada al final de cada transición antes de avanzar al siguiente turno. Considera consumidas las activaciones `COMPLETED`, `SKIPPED` y `CANCELLED`, y pendientes solo a los elegibles del roster sin activación terminal.
- Si el cierre procede, se incrementa la ronda o se finaliza la sesión y se emite `round:started` o el snapshot final.
- Si no procede, se activa el siguiente turno elegible.

---

## 5. Votaciones

### 5.1 Quién vota y desde dónde
Decisión adoptada:
- Cada participante califica desde su propio celular a quien salió al ruedo.
- La calificación se elige con una barra de 10 estrellas (1 a 10).
- El organizador no introduce notas de otros: solo ve el progreso y cierra la votación.
- El panel del organizador lista los votantes con estado "votó / pendiente" y el botón de cierre.

La captura centralizada por parte del organizador queda descartada para esta versión; podría añadirse después sin cambiar el modelo.

### 5.2 Reglas
- Calificación entera de 1 a 10, elegida con una barra de 10 estrellas.
- Un voto por votante y por participación.
- Nadie puede votarse a sí mismo.
- Votantes habilitados: se fija al iniciar la votación con los participantes activos en ese momento (`isActive = true`), excluyendo al evaluado. La conexión no influye: un participante desconectado conserva su derecho a voto y puede ejercerlo al reconectarse. La lista no cambia durante el proceso (ver 5.4).
- Los votos son privados durante la votación; solo se revelan al cerrarla.
- No se puede modificar un voto emitido.
- No se puede cerrar la votación mientras haya votos pendientes.
- La votación solo está disponible con la sesión en `PLAYING` y la fase `VOTING`.

### 5.3 Ciclo de la participación
1. El reto asignado se marca como realizado: `COMPLETED` inicia la fase `VOTING` (la asignación sigue `ASSIGNED`).
2. Los votantes registran su nota.
3. El organizador cierra al completarse los votos.
4. El motor calcula el promedio, persiste el puntaje y la asignación pasa a `COMPLETED`.
5. Se avanza el turno.

`SKIPPED` no abre votación: no persiste puntaje (`score = null`) y avanza de inmediato.

### 5.4 Lista de votantes y cierre
- Al abrir `VOTING` se calcula y persiste la lista de votantes habilitados (`voterIdsJson`).
- La lista se construye con `isActive = true`; `connectionStatus` no participa en el cálculo.
- `votesRequired` es el tamaño de esa lista y permanece fijo aunque alguien se desactive o desconecte después.
- Perder la conexión no quita el derecho a voto: el votante puede reconectarse y votar mientras la votación siga abierta.
- Una desactivación durante la votación no reduce los votos requeridos: si ese votante no puede votar, el organizador anula la participación.
- "Cerrar votación" solo se habilita cuando todos los votos de la lista fija están registrados.
- Si la lista queda vacía (solo el evaluado activo), la participación se cierra con 0 puntos y se registra como completada sin votos.
- Los conceptos quedan separados de forma explícita: `isActive` define la elegibilidad; `connectionStatus` es solo informativo; `voterIdsJson` define quién puede votar en esa participación.

### 5.5 Interfaz de votación
**Celular del participante**
- Nombre de quien realizó el reto y reto realizado.
- Barra de 10 estrellas: al tocar la estrella N se asigna la nota N (1–10) y se muestra el valor elegido.
- La barra inicia vacía; "Enviar voto" se habilita al elegir una nota.
- Estado tras votar: "voto registrado", "esperando a los demás", "no puedes votarte".

**Panel del organizador**
- Evaluado, reto y lista de votantes con estado.
- Contador "X de Y votos".
- Botón "Cerrar votación" (habilitado solo sin pendientes).
- Botón secundario "Anular participación" con confirmación.

**Pantalla del TV**
- "Votación en curso" con nombre y reto.
- Progreso de votos (sin mostrar notas).
- Al cerrar: puntaje obtenido y mini-ranking de la ronda.

### 5.6 Anulación
- El organizador puede anular una participación cuando la votación no puede completarse.
- La asignación pasa a `ANNULLED` con `cancelReason` obligatorio y `cancelledAt`.
- No persiste `score` (queda `null`) ni cuenta en el ranking competitivo, pero sí consume la participación de la ronda: no puede volver a ser seleccionado hasta la siguiente.
- El turno avanza dentro de la misma transacción; la sesión no queda bloqueada.
- Se emite `participation:annulled` con el motivo registrado.

### 5.7 Pausa
- Con la sesión en `PAUSED` no se aceptan votos ni cierres; el estado de la votación se conserva al reanudar.

### 5.8 Privacidad durante la votación
- Mientras la votación está abierta, la pantalla del TV muestra solo el progreso ("3 de 4 votos") y nunca las notas.
- Al cerrar, se revela el puntaje obtenido ("8,5 puntos") y el estado "Votación finalizada".
- Esto mantiene la emoción del TV sin influir en las calificaciones.

---

## 6. Puntuación

- Fórmula: `puntaje = suma de votos / cantidad de votos válidos`.
- Precisión: el servidor calcula el promedio y persiste `score` redondeado a 2 decimales. El ranking se calcula siempre con los valores persistidos; el redondeo a 1 decimal es solo de presentación.
- No se usa la suma de votos como puntaje.
- Se registra una sola puntuación por participación.
- El promedio simple es una decisión consciente: el resultado depende de cuántos votantes estaban habilitados en cada participación. Se mantiene por transparencia y no se añaden ponderaciones ni normalizaciones en esta versión.
- Tipos de cierre (no confundir):
  - `COMPLETED` con votos: puntaje = promedio persistido y `votesCount > 0`. Es puntuable.
  - `COMPLETED` sin votantes requeridos: puntaje 0 persistido y `votesCount = 0`. Es puntuable.
  - `SKIPPED`: turno cerrado sin votación. No persiste `score` (`score = null`) y `votesCount = 0`. Consume la participación de la ronda, aparece en el historial como "Reto saltado" y no participa en el ranking competitivo.
  - `ANNULLED`: sin puntaje (`score = null`), no compite ni puntúa, pero el participante ya consumió su participación de la ronda.
- No confundir `TurnActivation.status = SKIPPED` (turno omitido por inactividad, sin reto) con `ChallengeAssignment.status = SKIPPED` (reto saltado por el organizador). Ambos consumen la ronda, pero solo el segundo es un reto registrado.
- Persistir `score = null` en `SKIPPED` y `ANNULLED` evita confundir "cero puntos" con "sin puntaje".
- `status`, `score` y `votesCount` permiten distinguir cada caso en la interfaz y en el ranking.
- El puntaje y la cantidad de votos se persisten en la asignación para evitar recálculos inconsistentes.

---

## 7. Ranking

### 7.1 Ranking general
Solo entran participantes con al menos una participación puntuable (`COMPLETED` con `score` persistido). Quien solo acumuló `SKIPPED` o `ANNULLED` no aparece en el ranking competitivo; se muestra en el historial con la etiqueta "Sin puntaje".

Por participante:
- Posición.
- Nombre.
- Participaciones puntuables.
- Puntos acumulados (suma de puntajes persistidos).
- Promedio histórico (puntos acumulados / participaciones puntuables).

Orden: puntos acumulados descendente; desempate por promedio histórico descendente; luego nombre ascendente. Las posiciones empatadas comparten puesto (1, 2, 2, 4).

El cálculo usa los puntajes persistidos con 2 decimales; nunca valores redondeados en pantalla. `SKIPPED` y `ANNULLED` no aportan puntos ni participaciones puntuables, por lo que no diluyen el promedio.

### 7.2 Ranking de ronda
- Incluye solo las participaciones puntuables de la ronda actual (o la recién finalizada).
- Mismo criterio de orden y desempate.
- Las participaciones `SKIPPED` y `ANNULLED` se listan aparte como historial de la ronda, sin posición.
- Permite identificar al mejor de la ronda.

### 7.3 Dónde se muestra
- Panel del organizador: ranking general completo, ranking de ronda y sección "Sin puntaje".
- Pantalla del TV: top 5 general y ranking de la ronda al cerrar cada votación y al finalizar el juego.
- Celular: puesto y puntaje propio al finalizar la votación.

### 7.4 Cálculo
Se calcula en el servidor a partir de asignaciones y votos persistidos (sin totales denormalizados), suficiente para el tamaño de una reunión familiar. El snapshot incluye ambos rankings.

Filtro de participaciones puntuables: `status = COMPLETED` y `score IS NOT NULL`. El ranking nunca reinterpreta `null` como 0.

### 7.5 Participantes sin puntaje
- Un participante con cero participaciones puntuables no recibe posición.
- Su historial muestra retos saltados, turnos omitidos por inactividad, anulaciones y motivos.
- La UI los presenta en una sección "Sin puntaje" separada del ranking competitivo.

---

## 8. Modelo de datos

### 8.1 Resumen de cambios

| Modelo | Cambio | Motivo |
|---|---|---|
| `Vote` | Modelo nuevo | Registrar cada calificación individual |
| `ChallengeAssignment` | `score Float?`, `votesCount Int?`, relación `votes` | Persistir promedio y votos usados |
| `Participant` | Relación inversa `votes` | Autor de cada voto |
| `Session` | Relación inversa `votes`, `roundEligibleIdsJson String?` | Cascada, consultas por sesión y roster congelado por ronda |
| `TurnActivation` | `status` admite `SKIPPED` (sin columnas nuevas) | Registrar turnos omitidos por inactividad |

No se crea tabla de rondas ni de ranking: la ronda se deriva de `Session.currentRound` y `TurnActivation.roundNumber`, la elegibilidad se congela en `Session.roundEligibleIdsJson` y el ranking se calcula desde asignaciones y votos.

### 8.2 Esquema final de los modelos afectados

```prisma
model Session {
  id                          String   @id @default(cuid())
  code                        String   @unique
  name                        String
  status                      String   @default("WAITING")
  phase                       String?
  version                     Int      @default(0)
  totalRounds                 Int      @default(1)
  currentRound                Int      @default(1)
  roundEligibleIdsJson        String?
  organizerTokenHash          String   @unique
  currentTurnActivationId     String?
  selectedParticipantId       String?
  activeChallengeAssignmentId String?
  createdAt                   DateTime @default(now())
  startedAt                   DateTime?
  finishedAt                  DateTime?

  participants Participant[]
  turns        Turn[]
  challenges   Challenge[]
  assignments  ChallengeAssignment[]
  votes        Vote[]
  operations   GameOperation[]
  events       GameEvent[]
}

model Participant {
  id               String   @id @default(cuid())
  sessionId        String
  name             String
  accessTokenHash  String   @unique
  connectionStatus String   @default("disconnected")
  isActive         Boolean  @default(true)
  joinedAt         DateTime @default(now())

  session     Session               @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  turns       Turn[]
  assignments ChallengeAssignment[]
  votes       Vote[]

  @@index([sessionId, isActive])
}

model ChallengeAssignment {
  id               String    @id @default(cuid())
  sessionId        String
  turnActivationId String
  participantId    String
  challengeId      String
  status           String    @default("ASSIGNED")
  score            Float?
  votesCount       Int?
  voterIdsJson     String?
  cancelReason     String?
  cancelledAt      DateTime?
  assignedAt       DateTime  @default(now())
  completedAt      DateTime?

  session        Session        @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  turnActivation TurnActivation @relation(fields: [turnActivationId], references: [id], onDelete: Cascade)
  participant    Participant    @relation(fields: [participantId], references: [id], onDelete: Cascade)
  challenge      Challenge      @relation(fields: [challengeId], references: [id], onDelete: Cascade)
  votes          Vote[]

  @@index([sessionId, status])
  @@index([participantId, status])
  @@index([turnActivationId])
}

model Vote {
  id                 String   @id @default(cuid())
  sessionId          String
  assignmentId       String
  voterParticipantId String
  score              Int
  createdAt          DateTime @default(now())

  session    Session             @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  assignment ChallengeAssignment @relation(fields: [assignmentId], references: [id], onDelete: Cascade)
  voter      Participant         @relation(fields: [voterParticipantId], references: [id], onDelete: Cascade)

  @@unique([assignmentId, voterParticipantId])
  @@index([sessionId, createdAt])
}
```

Notas de tipos:
- `Float` funciona igual en SQLite y MSSQL; evita diferencias de `Decimal` entre proveedores.
- `score`, `votesCount`, `voterIdsJson`, `cancelReason` y `cancelledAt` son nullables para no tocar datos históricos.
- El promedio se guarda redondeado a 2 decimales al cerrar la votación.
- `voterIdsJson` contiene el arreglo JSON de IDs fijado al iniciar la votación.
- `roundEligibleIdsJson` contiene el arreglo JSON de IDs activos al iniciar cada ronda y no cambia hasta la siguiente.
- `score` solo se escribe en `COMPLETED`; `SKIPPED` y `ANNULLED` lo dejan en `null`.
- `ChallengeAssignment.status` admite `ASSIGNED`, `COMPLETED`, `SKIPPED`, `CANCELLED` (reasignación o desactivación) y `ANNULLED` (anulación del organizador, con motivo).

### 8.3 Procedimiento de migración

1. Detener el servidor de desarrollo (`npm run dev`). Prisma no puede regenerar el engine mientras el proceso lo tiene abierto (error `EPERM` en Windows).
2. Editar `server/prisma/schema.prisma` con los cambios de 8.2.
3. Ejecutar `npm run db:push -w server`. Crea la tabla `Vote` y añade las columnas nullables (`score`, `votesCount`, `voterIdsJson`, `cancelReason`, `cancelledAt`, `roundEligibleIdsJson`); no borra ni reescribe datos.
4. Si la regeneración automática falla, ejecutar `npm run db:generate -w server`.
5. Ejecutar `npm run typecheck` para actualizar los tipos del cliente Prisma en el código.
6. Reiniciar `npm run dev`.

La migración es aditiva: no se renombran ni eliminan columnas y las sesiones existentes siguen operativas.

### 8.4 Compatibilidad con datos existentes

- Asignaciones anteriores quedan con `score`, `votesCount`, `voterIdsJson`, `cancelReason` y `cancelledAt` en null.
- `roundEligibleIdsJson` queda en null en sesiones antiguas; al reanudar una sesión se recalcula con los activos del momento.
- El ranking solo considera asignaciones `COMPLETED` con `score` registrado; las antiguas y las `SKIPPED`/`ANNULLED` no se muestran como 0.
- Las asignaciones `CANCELLED`, `SKIPPED` y `ANNULLED` no aportan puntos ni participaciones puntuables.
- Al borrar una sesión se eliminan en cascada participantes, asignaciones y votos.
- No se requiere script de backfill.

### 8.5 Consultas afectadas

- `sessionInclude` debe ampliar las asignaciones para incluir sus votos:
  `assignments: { include: { votes: true } }`.
- La votación activa y los rankings se construyen desde ese mismo `include`, sin consultas adicionales por solicitud.
- El ranking general suma las asignaciones `COMPLETED` con `score` no nulo de la sesión; el ranking de ronda filtra además por `TurnActivation.roundNumber === Session.currentRound`.

### 8.6 Invariantes

- Un voto por `(assignmentId, voterParticipantId)`.
- `Vote.score` entero entre 1 y 10; se valida también en el servidor.
- Coherencia de sesión: `Vote.sessionId`, `ChallengeAssignment.sessionId` y el `sessionId` del votante deben coincidir. Se valida en la transacción del voto, no solo por las FKs individuales.
- El votante debe pertenecer a `voterIdsJson`, no ser el evaluado y estar activo al fijar la lista.
- `Session.roundEligibleIdsJson` se escribe una sola vez por ronda y no cambia hasta la siguiente.
- `ChallengeAssignment.voterIdsJson` se escribe una sola vez al iniciar la votación y no cambia.
- `votesRequired` = cantidad de IDs de `voterIdsJson`.
- `ChallengeAssignment.score` solo se escribe en `COMPLETED` (al cerrar la votación o sin votantes requeridos). `SKIPPED` y `ANNULLED` lo dejan en `null`.
- `votesCount` coincide con la cantidad de votos usados en el promedio y es `0` cuando no hay votos.
- `ANNULLED` exige `cancelReason` y no escribe puntaje.
- Las asignaciones `CANCELLED`, `SKIPPED` y `ANNULLED` no aportan al ranking competitivo.
- El cierre de votación valida los votos dentro de la transacción, no solo en la UI.
- El cierre de ronda se evalúa en un único punto (4.4) tras cada transición relevante.

---

## 9. Máquina de estados

### 9.1 Fases de sesión

```
SPIN_PARTICIPANTS → SPIN_CHALLENGE → CHALLENGE_ACTIVE → VOTING → (siguiente turno)
                                          │
                                          └─ SKIPPED / ANNULLED / CANCELLED → (siguiente turno)

(turno de un participante inactivo) → activación SKIPPED → (siguiente turno)
```

- Se añade `VOTING` a `SessionPhase`.
- `Session.status` sigue igual: `WAITING`, `READY`, `PLAYING`, `PAUSED`, `FINISHED`.

### 9.2 Acciones del motor

| Acción | Actor | Efecto |
|---|---|---|
| `VOTE_SUBMIT` | Participante de la lista fija | Valida contra la lista y registra un voto |
| `CLOSE_VOTING` | Organizador | En transacción: relee votos, valida lista completa, calcula puntaje, cierra y avanza |
| `CANCEL_PARTICIPATION` | Organizador | Marca `ANNULLED` con motivo, no puntúa, avanza el turno y consume la participación de la ronda |
| `RESOLVE_CHALLENGE` | Organizador | `COMPLETED` abre `VOTING`; `SKIPPED` cierra sin puntaje; `REASSIGN` se mantiene en `CHALLENGE_ACTIVE` |

El cierre y la anulación comprueban fase, estado y votos dentro de la misma transacción que persiste el cambio.

Todas las acciones que consumen participación o alteran la actividad de un participante (cerrar votación, saltar, anular, desactivar, reactivar, avanzar turno) invocan `evaluateRoundCompletion()` (4.4) al final de la transacción. Ninguna de ellas cierra la ronda por su cuenta.

### 9.3 Eventos

| Evento | Contenido |
|---|---|
| `voting:started` | `assignmentId`, `participantId`, `challengeTitle`, `startedAt` |
| `vote:submitted` | `assignmentId`, `voterParticipantId`, `votesReceived`, `votesRequired` (sin nota) |
| `voting:closed` | `assignmentId`, `participantId`, `score`, `votesCount` |
| `participation:annulled` | `assignmentId`, `participantId`, `reason` |
| `turn:skipped` | `participantId`, `roundNumber` (turno omitido por inactividad) |
| `round:started` | `roundNumber`, `totalRounds` |
| `game:finished` | ranking final en el snapshot |

`challenge:completed` se mantiene al cerrar la votación o al saltar, para no romper la pantalla actual.

---

## 10. Contratos de datos

### 10.1 Snapshot

```ts
interface SessionSnapshot {
  // campos actuales...
  round: {
    number: number;
    total: number;
    eligibleParticipantIds: string[];
  };
  voting: {
    assignmentId: string;
    participantId: string;
    participantName: string;
    challengeTitle: string;
    voters: {
      participantId: string;
      name: string;
      hasVoted: boolean;
      isActive: boolean;
      connectionStatus: string;
    }[];
    votesReceived: number;
    votesRequired: number;
  } | null;
  rankings: {
    round: RankingEntry[];
    overall: RankingEntry[];
    unscored: UnscoredParticipant[];
  };
}

interface RankingEntry {
  participantId: string;
  name: string;
  position: number;
  participations: number; // solo puntuables
  totalPoints: number;
  average: number;
}

interface UnscoredParticipant {
  participantId: string;
  name: string;
  skipped: number;
  annulled: number;
}
```

- Durante la votación no se difunden las notas individuales; solo `hasVoted` y contadores.
- La lista `voters` se construye desde `voterIdsJson` y permanece fija durante toda la votación.
- `round.eligibleParticipantIds` es el roster congelado al iniciar la ronda.
- `isActive` y `connectionStatus` son informativos: ni uno ni otro alteran `voters` ni `votesRequired`.
- `rankings` solo contiene participaciones puntuables; `unscored` lista a quienes no tienen puntaje.
- En `unscored`, `skipped` incluye retos saltados y turnos omitidos por inactividad; `annulled` cuenta anulaciones.
- Al cerrar, `voting:closed` revela el puntaje y el promedio.
- El voto propio se mantiene en el cliente; el servidor valida y lo persiste.
- Puntos de extensión futuros (podio, ceremonia, historial individual): ver sección 18.

### 10.2 Socket

- `vote:submit` (solo participante autenticado): `{ score }` + ACK con snapshot.
- `voting:close` (solo organizador): `{ operationId }` + ACK.
- `participation:annul` (solo organizador): `{ assignmentId, reason, operationId }` + ACK.
- Los errores usan el formato actual `{ code, message }`: `INVALID_PHASE`, `NOT_ELIGIBLE_VOTER`, `SELF_VOTE`, `VOTE_ALREADY_SUBMITTED`, `PENDING_VOTES`, `INVALID_SCORE`.

---

## 11. Seguridad, autorización e idempotencia

- El servidor es autoritativo: el cliente solo solicita acciones.
- Solo un participante autenticado puede votar, y únicamente como él mismo.
- Solo el organizador autenticado cierra o anula.
- Validaciones en el motor, no en la UI:
  - fase y estado correctos;
  - evaluado distinto del votante;
  - votante incluido en `voterIdsJson` (lista fija); la conexión no es requisito;
  - coherencia de sesión entre voto, asignación y votante;
  - nota entera 1–10;
  - un voto por votante y participación.
- Idempotencia:
  - votos: restricción única `(assignmentId, voterParticipantId)`; un reintento devuelve éxito sin duplicar;
  - cierre y anulación: `GameOperation` con `operationId`, igual que el resto del juego.
- La sesión pausada rechaza votos y cierres.

### 11.1 Operaciones simultáneas

- El cierre se ejecuta en una transacción interactiva: dentro de ella se relee la lista fija de votantes y sus votos, se valida que no falte ninguno y solo entonces se calcula y persiste el puntaje.
- Si un voto llega mientras se cierra:
  - si se confirma antes de la relectura, cuenta y el cierre puede completarse;
  - si llega después, el cierre ya falló con `PENDING_VOTES` y no dejó efectos; el voto se registra y el organizador puede cerrar de nuevo.
- El voto también se valida en transacción (fase, lista fija, no duplicado) para evitar carreras entre votantes.
- SQLite serializa las escrituras; al migrar a MSSQL se usará transacción serializable o control de versión por fila.

### 11.2 Integridad relacional
- `Vote.sessionId` debe coincidir con `assignment.sessionId` y con `voter.sessionId`.
- El `voterParticipantId` no puede ser el `participantId` de la asignación.
- El votante debe estar en `voterIdsJson` de esa asignación.
- Estas comprobaciones se ejecutan dentro de la misma transacción que inserta el voto, antes de escribir.
- No se confía en que las FKs individuales garanticen la coherencia entre sesiones: una petición manipulada podría mezclar IDs de sesiones distintas.

---

## 12. Experiencia por pantalla

### Participante
- Fase de reto: estado actual.
- Fase de votación: formulario con reto y evaluado, barra de 10 estrellas y confirmación.
- Tras votar: "voto enviado, esperando a los demás".
- Si se reconecta durante la votación y aún no votó, puede hacerlo con normalidad.
- Si no puede votar: mensaje claro ("no puedes votarte", "espera tu turno").
- Al cerrar: puntaje del evaluado y su posición actual.
- Si solo tiene retos saltados o anulados, ve su historial sin posición en el ranking.

### Organizador
- Panel de votación con evaluado, reto, votantes y contadores.
- Cierre bloqueado hasta completar votos, con anulación como salida.
- Ranking general, ranking de ronda y sección "Sin puntaje".
- Rondas: mismas acciones actuales de agregar/quitar.

### Pantalla del TV
- Progreso de votación sin revelar notas ("3 de 4 votos").
- Al cerrar: puntaje ("8,5 puntos"), quién lidera la ronda y top 5 general.
- Al finalizar: ranking completo y ganador.

---

## 13. Persistencia y compatibilidad

- Usar Prisma y SQLite actuales; sin infraestructura nueva.
- `prisma db push` para `Vote`, columnas de puntaje y `roundEligibleIdsJson`.
- Sesiones anteriores a la mejora:
  - sus asignaciones no tienen votos ni puntaje;
  - no se recalculan ni se muestran como 0;
  - el ranking solo considera participaciones `COMPLETED` con puntaje registrado.
- Las asignaciones `SKIPPED` y `ANNULLED` se conservan con `score = null` y su motivo cuando aplique.
- El historial de votos y puntajes no se elimina al iniciar una ronda nueva.
- Borrar una sesión elimina en cascada participantes, asignaciones y votos.

---

## 14. Reglas de negocio obligatorias

1. La elegibilidad de cada ronda se congela con los participantes activos al inicio de esa ronda.
2. Cada elegible realiza o consume exactamente un turno por ronda.
3. No se puede seleccionar dos veces al mismo participante en una ronda.
4. La selección sigue siendo aleatoria.
5. Toda participación `COMPLETED` requiere votación.
6. Nadie puede calificarse a sí mismo.
7. Cada votante vota una sola vez por participación.
8. La lista de votantes se fija al abrir la votación; la conexión no altera la lista ni los votos requeridos.
9. No se cierra una votación con votos pendientes (salvo anulación).
10. La puntuación es el promedio simple de los votos.
11. Los puntajes se acumulan entre rondas usando los valores persistidos.
12. La ronda termina cuando no quedan elegibles pendientes de consumir su participación; la condición se evalúa en un único punto (4.4).
13. Al iniciar una ronda se recalcula y persiste la lista de elegibles.
14. `SKIPPED` y `ANNULLED` consumen participación, no puntúan y no entran al ranking competitivo; quedan en el historial.
15. El historial de resultados y los motivos de anulación se conservan.
16. Un participante sin participaciones puntuables no recibe posición en el ranking.
17. Reactivarse tras un turno saltado no habilita un nuevo turno en la misma ronda.
18. Un turno omitido por inactividad se registra como activación `SKIPPED`, consume la participación y no genera reto ni puntaje.
19. Ninguna acción cierra la ronda por su cuenta: todas pasan por `evaluateRoundCompletion()`.

---

## 15. Plan de implementación

### Fase 0. Contraste con el código real
- Revisar el repositorio y confirmar nombres, estados, fases, eventos y componentes descritos en la sección 3.1.
- Ajustar este documento si algo difiere antes de escribir código.
- Verificación: lista de discrepancias resuelta.

### Fase 1. Esquema Prisma y migración
- Añadir `Vote`, `ChallengeAssignment.score`, `votesCount`, `voterIdsJson`, `cancelReason`, `cancelledAt` y `Session.roundEligibleIdsJson`.
- Aplicar `db push` y regenerar Prisma.
- Verificación: esquema sincronizado, tipos actualizados y typecheck.

### Fase 2. Motor de juego y pruebas
- Añadir `VOTING` a las fases y las acciones `VOTE_SUBMIT`, `CLOSE_VOTING` y `CANCEL_PARTICIPATION`.
- Congelar la elegibilidad por ronda en `roundEligibleIdsJson` y hacer que `isEligible` consulte el roster y las activaciones terminales.
- Incluir `ANNULLED` en `hasResolvedAssignmentInCurrentRound`.
- Registrar como `TurnActivation` `SKIPPED` los turnos omitidos por inactividad y ajustar el avance para no saltarlos en silencio.
- Fijar la lista de votantes al abrir la votación (`voterIdsJson`).
- Ajustar `RESOLVE_CHALLENGE`: `COMPLETED` abre votación; `SKIPPED` cierra sin puntaje.
- Calcular promedio con valores persistidos y avanzar turno al cerrar o anular.
- Implementar `evaluateRoundCompletion()` como único punto de cierre y llamarlo tras cada transición.
- Verificación: pruebas unitarias de votación, promedio, anulación, saltos, rondas y reactivaciones.

### Fase 3. Persistencia y Socket.IO
- Persistir votos y puntajes en transacción; cierre con relectura de votos.
- Validar en servidor la coherencia de sesión de cada voto y la pertenencia a `voterIdsJson`.
- Exponer votación, rankings y participantes sin puntaje en el snapshot.
- Añadir canales Socket.IO con autorización e idempotencia.
- Verificación: E2E con dos participantes y dos rondas, incluido cierre concurrente.

### Fase 4. Interfaces de los tres roles
- Participante: formulario de voto y estados.
- Organizador: panel de votación, cierre, anulación y rankings.
- TV: progreso sin notas, puntaje al cerrar y rankings.
- Verificación en navegador de los tres roles.

### Fase 5. Regresión y cierre
- Pruebas de regresión del flujo actual (ruletas, pausa, reasignación, saltar, finalizar).
- Casos: autovoto, voto duplicado, cierre con pendientes, salto, anulación, empate, operaciones simultáneas.
- Ejecutar los escenarios de extremo a extremo de 15.1.
- Verificación final de criterios de aceptación.

### 15.1 Escenarios de extremo a extremo
Además de las pruebas unitarias, ejecutar estos flujos completos sobre el servidor real:

| Escenario | Resultado esperado |
|---|---|
| 5 participantes, 2 rondas, todos completan | 10 participaciones puntuables; cada ronda cierra una sola vez |
| Un participante se desconecta durante una votación | La votación sigue abierta; al reconectarse puede votar; `votesRequired` no cambia |
| El organizador anula una participación | Avanza el turno, sin puntaje, consume la ronda y no reaparece en ella |
| Todos votan con la misma nota | El promedio persistido coincide exactamente con esa nota |
| Dos participantes empatan | Se aplica el desempate por promedio histórico y luego nombre |
| El último elegible completa su reto | La ronda cierra una sola vez y arranca la siguiente o finaliza la sesión |
| Se pausa durante una votación | Estado y votos se conservan; no se aceptan votos ni cierres en pausa |
| Se reinicia el servidor durante una votación | Se recupera la votación pendiente con la lista fija y los votos emitidos |
| Se envía dos veces el mismo voto | Idempotente: no se duplica y devuelve éxito |
| Dos votantes votan simultáneamente | Ambos votos se registran |
| Un participante se desactiva antes de su turno | Su activación se registra `SKIPPED` (sin reto), consume la ronda y no vuelve en ella |
| Se reactiva después de su turno saltado | No participa en la ronda actual; vuelve a ser elegible la siguiente |
| Participante solo con `SKIPPED`/`ANNULLED` | Aparece en "Sin puntaje", sin posición en el ranking |
| Voto manipulado con IDs de otra sesión | Se rechaza por la validación de coherencia de sesión |
| Voto con nota fuera de 1–10 | Se rechaza con `INVALID_SCORE` |

---

## 16. Criterios de aceptación

- Se inicia una ronda con los participantes activos en ese momento y la elegibilidad queda congelada.
- La ruleta solo ofrece participantes elegibles pendientes de la ronda.
- Cada elegible realiza o consume un turno una sola vez por ronda.
- Al completar un reto se abre la votación y la lista de votantes queda fija.
- La votación se realiza desde el celular de cada participante con una barra de 10 estrellas.
- Un participante desconectado puede votar al reconectarse mientras la votación siga abierta.
- Se impide la autocalificación y el voto duplicado.
- No se puede cerrar con votos pendientes; existe la anulación como salida.
- La anulación registra motivo, avanza el turno y no permite repetir al participante en la ronda.
- Un turno saltado consume la participación y el participante no reingresa en la misma ronda aunque se reactive.
- El promedio se calcula y persiste correctamente; el ranking usa esos valores persistidos.
- `SKIPPED` y `ANNULLED` no aparecen en el ranking competitivo y sí en el historial o en "Sin puntaje".
- Un participante sin participaciones puntuables no recibe posición.
- Los puntos se acumulan entre rondas.
- La ronda cierra mediante `evaluateRoundCompletion()` cuando no quedan elegibles pendientes, y la siguiente recalcula elegibles.
- El ranking general y el de ronda son correctos y estables ante empates.
- Votos y cierre simultáneos no corrompen el estado (transacción y relectura).
- Un voto con IDs de otra sesión o con nota fuera de rango se rechaza.
- El juego actual sigue funcionando: ruletas, pausa, reasignación, saltar, finalizar.

---

## 17. Riesgos y decisiones

Riesgos:
- Votantes desconectados que bloquean el cierre: mitigado porque la conexión no quita el derecho a voto y con la anulación como salida.
- Notas reveladas antes de tiempo: se evita difundiendo solo `hasVoted`.
- Operaciones simultáneas de voto y cierre: se cubren con transacción y relectura.
- Reactivaciones que alteran la composición de la ronda: mitigado con el roster congelado y el consumo único.
- Cierre de ronda ejecutado en varios puntos: mitigado con `evaluateRoundCompletion()` como único punto.
- Votos manipulados entre sesiones: mitigado con la validación de coherencia en la transacción.
- Cambios en el flujo de resolución: se cubren con pruebas de regresión.
- Acumulación de votos en sesiones largas: consultas acotadas por sesión; volumen familiar.

Decisiones adoptadas con la revisión:
1. La elegibilidad se congela al inicio de cada ronda; quien se reactiva tras un turno saltado vuelve la ronda siguiente.
2. La lista de votantes se fija al iniciar la votación y los votos requeridos no cambian.
3. `isActive` define elegibilidad; `connectionStatus` es informativo y no quita el derecho a voto.
4. La anulación registra motivo, avanza el turno, consume la participación de la ronda y no puntúa.
5. `SKIPPED` y `ANNULLED` consumen la participación, se persisten con `score = null` y quedan fuera del ranking competitivo.
6. El ranking solo considera participaciones `COMPLETED` con `score` persistido; el redondeo es solo de presentación.
7. Los participantes sin puntaje aparecen en "Sin puntaje", sin posición.
8. El cierre valida votos y coherencia de sesión dentro de una transacción.
9. Cada participante vota desde su celular con una barra de 10 estrellas.
10. El cierre de ronda se decide en un único punto del motor.

Pendiente de confirmar:
1. Top 5 en TV y ranking completo en el panel (recomendado).
2. Qué mejoras de experiencia de la sección 18 entran en la próxima versión.

---

## 18. Mejoras de experiencia previstas (no implementadas en v1.2)

Se documentan para no perderlas y para que el snapshot las soporte sin rediseño. No forman parte del alcance de esta versión.

- Pantalla de clasificación en el TV: podio de los tres primeros, top 5 y líder actual; actualización tras cada votación. Se construye desde `rankings.overall` y `rankings.round`.
- Confirmación visual del voto: estrellas seleccionadas y estado "voto registrado". El servidor sigue siendo idempotente para impedir dobles envíos.
- Ceremonia al cerrar cada ronda: ganador, segundo y tercero de la ronda. Se construye desde `rankings.round` sin cambiar el modelo.
- Historial individual: retos, puntuaciones recibidas y evolución por ronda. Reutiliza asignaciones y votos persistidos; si se necesita una vista dedicada, se añadirá un campo `history` al snapshot.
- Puntos de extensión del snapshot: `round`, `rankings` y un futuro `history` por participante; no requieren cambios de esquema adicionales.

---

## 19. Restricciones

- No reconstruir la aplicación ni reemplazar la ruleta actual.
- No introducir dependencias ni infraestructura innecesarias.
- No modificar información histórica existente.
- Implementar de forma incremental y verificable, manteniendo las funcionalidades actuales.
