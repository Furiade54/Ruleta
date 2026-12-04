PLAN.md
Ruleta Familiar — Plataforma de juegos interactivos

Versión: 1.0
Estado: Planificación inicial
Tipo de proyecto: Aplicación web interactiva en tiempo real

1. Descripción del proyecto

Ruleta Familiar es una aplicación web diseñada para dinamizar reuniones familiares, cumpleaños y celebraciones mediante un juego de participación colectiva.

Los invitados ingresan a través de un enlace compartido por el organizador, se registran con su nombre y participan desde sus propios dispositivos móviles.

La aplicación cuenta con dos ruletas principales:

Ruleta de participantes: selecciona aleatoriamente a una persona.
Ruleta de retos: asigna una actividad divertida a la persona seleccionada.

El juego se desarrolla simultáneamente en dos interfaces:

Pantalla principal: proyectada en un televisor o monitor, donde se muestran las ruletas, animaciones, participantes y resultados.
Pantalla de participante: abierta desde el celular, donde cada invitado puede interactuar exclusivamente cuando tiene autorización para hacerlo.

El sistema será administrado por un organizador que controla el inicio, los turnos, la ejecución de los retos y la finalización del juego.

2. Objetivos
2.1. Objetivo general

Desarrollar una aplicación web que permita organizar juegos familiares interactivos, sincronizados en tiempo real y accesibles desde cualquier dispositivo con navegador web.

2.2. Objetivos específicos
Permitir la inscripción de participantes mediante un enlace.
Gestionar las sesiones de juego.
Sincronizar todos los dispositivos en tiempo real.
Implementar una ruleta aleatoria de participantes.
Implementar una ruleta aleatoria de retos.
Controlar los turnos y permisos de interacción.
Evitar que una persona participe más de una vez como seleccionada.
Mostrar el progreso del juego.
Mantener un historial de participantes y retos.
Permitir que el organizador controle la actividad.
Preparar la arquitectura para migrar de SQLite a SQL Server.
3. Stack tecnológico
Frontend
React
Vite
TypeScript
Tailwind CSS para estilos.
Motion para React (antes Framer Motion) para las animaciones de las ruletas y canvas-confetti para las celebraciones.
Socket.IO Client.
Backend
Node.js
Express
TypeScript
Socket.IO Server.
Zod para validación de payloads.
Base de datos

Etapa inicial:

SQLite.

Etapa posterior:

Microsoft SQL Server (MSSQL).
Arquitectura de persistencia

Se implementará una capa de acceso a datos independiente de la lógica de negocio.

Se utilizará Prisma ORM por su compatibilidad con SQLite y SQL Server.

La lógica del juego no deberá depender directamente de consultas SQL específicas de SQLite.

Se definirán interfaces de repositorio y transacciones delimitadas. Antes de la migración definitiva se ejecutarán pruebas de integración de persistencia con ambos motores.

Restricciones de compatibilidad (aplican desde el primer día para no bloquear la migración):

SQLite no soporta enums en Prisma: los estados se modelan como String y se validan en código.
SQLite no soporta el tipo Json: los campos JSON (por ejemplo eventData) se guardan como String serializado.
Fechas en UTC (ISO 8601); la zona horaria se resuelve únicamente en el cliente.
Identificadores String con cuid (no autoincrement), válidos en ambos motores.
Pruebas y calidad
Vitest para pruebas unitarias y de integración (compatible con Vite).
El motor de juego se implementa con funciones puras y RNG inyectable (semilla) para testear las reglas de forma determinista.

4. Arquitectura general

La aplicación estará organizada bajo una arquitectura cliente-servidor.

```text
                    ┌──────────────────────┐
                    │      ORGANIZADOR     │
                    │   Panel de control   │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │                      │
                    │     BACKEND API      │
                    │                      │
                    │    Node.js/Express   │
                    │       Socket.IO      │
                    │                      │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │     PERSISTENCIA     │
                    │                      │
                    │       SQLite         │
                    │          │           │
                    │     Futuro MSSQL     │
                    └──────────────────────┘
                               │
                    Eventos en tiempo real
                               │
             ┌─────────────────┼─────────────────┐
             │                 │                 │
       ┌─────▼─────┐     ┌─────▼─────┐     ┌─────▼─────┐
       │  CELULAR  │     │ TELEVISOR │     │  CELULAR  │
       │ INVITADO  │     │ PRINCIPAL │     │ INVITADO  │
       └───────────┘     └───────────┘     └───────────┘
```

5. Módulos funcionales
5.1. Gestión de sesiones

El organizador podrá:

Crear una nueva sesión de juego.
Generar un código único.
Obtener un enlace de inscripción.
Consultar los participantes registrados.
Iniciar el juego.
Pausar el juego.
Reanudar el juego.
Finalizar la sesión.

Cada sesión tendrá un estado:

WAITING: esperando participantes.
READY: lista para iniciar.
PLAYING: juego en ejecución.
PAUSED: juego pausado.
FINISHED: juego finalizado.
5.2. Inscripción de participantes

Cada sesión tendrá un enlace de acceso.

Ejemplo:

https://dominio.com/join/CODIGO-SESIÓN

El participante podrá:

Abrir el enlace.
Escribir su nombre.
Confirmar su inscripción.
Esperar a que el organizador inicie el juego.

Reglas:

No se requiere crear una cuenta.
El nombre será obligatorio y se normalizará (trim, longitud máxima, sin caracteres de control).
Los nombres repetidos están permitidos: en un entorno familiar puede haber dos personas con el mismo nombre. La unicidad es por participante, no por nombre.
Cada participante tendrá un identificador único y un accessToken secreto que se guarda en localStorage y se valida en el servidor.
El accessToken es lo que permite reconectar y recuperar la identidad sin cuenta. Si el usuario borra el almacenamiento del navegador, el organizador puede generar un nuevo enlace de acceso para él.
La inscripción se cierra cuando el organizador inicia el juego. Quien abra el enlace después entra en modo espectador y no participa de la ruleta.
Los participantes podrán visualizar el estado de la sala.
5.3. Pantalla principal del televisor

Será la pantalla central de la actividad.

Características:

Visualización permanente de la ruleta principal.
Nombres de los participantes elegibles.
Animaciones de giro.
Nombre del participante seleccionado.
Visualización de la ruleta de retos.
Reto seleccionado.
Indicador claro de quién debe participar (turno actual).
Contador de participantes.
Historial de participación.
Lista de quiénes ya cumplieron su reto.
Indicador de progreso.
Cuenta regresiva visual y sonora antes de revelar al seleccionado, con efecto visual especial y activación de audio por interacción en el televisor.
Código QR de inscripción visible mientras la inscripción está abierta.
Animaciones de celebración.

La interfaz estará diseñada para pantallas grandes y será adaptable a diferentes resoluciones.

Wallpaper de la pantalla del televisor:

La pantalla usará wallpaper-tv-1920x1080.webp como fondo fijo, una imagen temática de cumpleaños de 1920×1080.
Se aplicará a pantalla completa con background-size: cover y background-position: center, sin deformar la imagen.
Se usará un overlay oscuro suave cuando haga falta para garantizar el contraste de textos y ruletas.
La pista central de la imagen queda libre para ubicar la ruleta principal.

5.4. Pantalla del participante

Cada invitado tendrá una interfaz individual desde su celular.

Estados posibles:

Esperando:

Mensaje indicando que debe esperar.
Información de su turno.
Estado actual del juego.

Turno activo:

Botón para girar la ruleta principal.
El botón se habilita únicamente cuando el servidor autoriza la acción y el participante es el titular del turno actual.

Participante seleccionado:

Mensaje indicando que fue seleccionado.
Botón para girar la ruleta de retos, habilitado únicamente para el participante seleccionado.

Reto asignado:

Visualización del reto.
Instrucciones para cumplirlo.

Turno finalizado:

Mensaje de confirmación.
Indicador de que debe esperar.

Resto de participantes:

Interfaz en modo espera; ven el desarrollo del juego pero no pueden girar.

Principio de simplicidad: una sola acción principal visible a la vez, botón grande y un mensaje inequívoco de espera o de giro, comprensible para niños y personas mayores.

El cliente nunca tendrá autoridad para decidir si puede girar. Esta autorización siempre será validada por el backend.

5.5. Ruleta de participantes

Funcionamiento:

Cargar los participantes elegibles.
Seleccionar aleatoriamente un participante.
Ejecutar la animación sincronizada.
Revelar el resultado.
Registrar la selección.
Esperar el cumplimiento del reto.
Retirar al participante de la lista de elegibles.

Reglas:

No repetir participantes seleccionados.
No permitir seleccionar a una persona que ya haya participado.
Excluir al participante que está realizando la acción de selección (el titular del turno).
La elegibilidad no se almacena: un participante deja de ser elegible cuando tiene al menos una asignación resuelta como COMPLETED o SKIPPED. Las asignaciones CANCELLED no afectan su elegibilidad.
No se retira al participante al terminar la animación, sino cuando su reto queda resuelto.
Un participante nunca puede tener dos asignaciones vigentes (ASSIGNED) al mismo tiempo.
Actualizar la ruleta después de cada participación confirmada.
5.6. Ruleta de retos

Los retos no están predefinidos en la aplicación. El organizador, como administrador del sistema, es quien digita los retos de cada sesión desde el panel de administración.

El conjunto de retos queda abierto: se pueden crear, editar y desactivar retos antes de iniciar el juego y también durante la partida. La ruleta de retos solo utiliza los retos activos de la sesión.

Categorías sugeridas (opcionales):

Baile.
Canto.
Actuación.
Imitación.
Memoria.
Fotografía.
Interacción familiar.
Retos sorpresa.

Funcionamiento:

El participante seleccionado recibe autorización.
Presiona el botón de girar.
El servidor selecciona aleatoriamente un reto activo de la sesión.
Se sincroniza la animación.
El reto aparece en el televisor y en el celular.
El organizador confirma su cumplimiento.

Reglas:

Se requiere al menos un reto activo para iniciar el juego.
Durante la partida, la desactivación del último reto activo se rechaza.
Evitar retos repetidos hasta agotar la lista de retos activos.
Cuando se agota el catálogo en una sesión, se reinicia el conjunto de retos usados y se vuelve a barajar.
Un reto añadido durante el juego entra en las selecciones siguientes.
Editar o desactivar un reto no altera una asignación ya vigente.
Registrar cada reto asignado.
El organizador puede: confirmar el reto como cumplido, asignar otro reto o saltarlo. Saltar un reto cuenta como cumplido para evitar que el juego quede bloqueado.
5.7. Gestión de turnos

El sistema separa dos conceptos:

Cola de turnos:

Determina quién tiene derecho a iniciar cada ronda.

Lista de participantes elegibles:

Contiene las personas que todavía no han cumplido un reto.

Esta separación permite mantener la rotación de turnos sin perder el control de los participantes que ya salieron de la ruleta.

Reglas de la cola de turnos:

Al iniciar el juego se crea un registro Turn por cada participante inscrito, en el orden de inscripción (turnNumber 1..N).
La cola es circular: después del último turno se vuelve al primero.
Los registros Turn representan posiciones fijas de la cola y no guardan estado de ronda.
Cada vez que se activa un turno se crea un TurnActivation con activationNumber y startedAt, de modo que la primera y la segunda vuelta de una misma posición quedan diferenciadas en el historial.
Al iniciar el juego, el primer turno se asigna al primer participante de la cola.
El titular del turno es el participante asociado a currentTurnActivationId. Es el único que puede girar la ruleta de participantes.
El titular del turno se excluye de la selección en esa ronda. Si ya no es elegible, la exclusión no tiene efecto práctico.
Al finalizar la ronda (reto confirmado, reasignado o saltado) se cierra la activación y el turno avanza al siguiente participante activo de la cola.
Los participantes desactivados por el organizador se saltan.

Reglas de elegibilidad:

Un participante es elegible si está activo y no tiene ninguna asignación resuelta como COMPLETED o SKIPPED en la sesión.
Las asignaciones CANCELLED no afectan la elegibilidad.
La elegibilidad es un valor derivado; no se guarda como columna para evitar inconsistencias.
Un participante nunca puede tener dos asignaciones vigentes (ASSIGNED) al mismo tiempo.
El participante seleccionado solo deja de ser elegible cuando su reto queda resuelto, no al terminar la animación.

El servidor administrará y persistirá:

Activación de turno vigente (currentTurnActivationId).
Participante seleccionado.
Fase actual de la ronda.
Estado del reto.
Participantes pendientes y participantes que ya cumplieron.
5.8. Regla especial de los últimos dos participantes

La regla se deriva del flujo general, sin código especial:

Con dos participantes elegibles se gira la ruleta normalmente, excluyendo al titular del turno.
Si el titular del turno es uno de los dos elegibles, el otro queda seleccionado de forma determinista y la ruleta anima hacia ese resultado.
El seleccionado recibe su reto y, al confirmarse, deja de ser elegible.
Cuando queda un solo participante elegible, no se gira la primera ruleta: pasa directamente a la ruleta de retos.
Al confirmar el reto del último participante, la lista de elegibles queda vacía y el juego finaliza.

Casos límite:

Con un solo elegible se omite la ruleta de participantes.
Con cero elegibles el juego finaliza sin más acciones.

5.9. Panel de administración

El organizador tendrá acceso a un panel con las siguientes opciones:

Crear sesión.
Consultar inscritos.
Ver participantes conectados y quiénes ya cumplieron.
Iniciar juego.
Pausar y reanudar.
Resolver una ronda bloqueada (botón de emergencia).
Consultar el turno actual.
Confirmar reto cumplido.
Reasignar o saltar retos.
Digitar y editar los retos de la sesión.
Ver una vista previa de los retos antes de iniciar.
Generar un nuevo enlace de acceso para un participante.
Gestionar participantes.
Consultar historial.
Finalizar juego con confirmación previa.

Las operaciones administrativas estarán protegidas mediante el organizerToken de la sesión.

5.10. Máquina de estados y transiciones

El estado de la sesión se compone de dos campos: Session.status y Session.phase.

status:

WAITING: inscripción abierta.
READY: hay al menos dos participantes activos y un reto activo, y se puede iniciar.
PLAYING: juego en ejecución.
PAUSED: juego suspendido.
FINISHED: juego finalizado.

phase (solo aplica con status PLAYING):

SPIN_PARTICIPANTS: se espera el giro del titular del turno.
SPIN_CHALLENGE: se espera el giro de retos del participante seleccionado.
CHALLENGE_ACTIVE: hay un reto asignado esperando la resolución del organizador.

Transiciones:

| Estado actual | Evento | Estado siguiente |
|---|---|---|
| WAITING | Se alcanzan 2 participantes activos y hay al menos un reto activo | READY |
| READY | Cae por debajo de 2 participantes activos o se queda sin retos activos | WAITING |
| READY | El organizador inicia el juego | PLAYING / SPIN_PARTICIPANTS |
| PLAYING / SPIN_PARTICIPANTS | Giro válido del titular | PLAYING / SPIN_CHALLENGE |
| PLAYING / SPIN_PARTICIPANTS | Queda un solo elegible al entrar en la fase | PLAYING / SPIN_CHALLENGE con ese participante |
| PLAYING / SPIN_CHALLENGE | Giro válido del seleccionado | PLAYING / CHALLENGE_ACTIVE |
| PLAYING / CHALLENGE_ACTIVE | Organizador confirma, reasigna o salta el reto | PLAYING / SPIN_PARTICIPANTS |
| PLAYING / CHALLENGE_ACTIVE | No quedan elegibles | FINISHED |
| READY o PLAYING | Organizador pausa | PAUSED (se recuerda el estado previo) |
| PAUSED | Organizador reanuda | READY o PLAYING con la fase recordada |
| READY, PLAYING o PAUSED | Organizador finaliza | FINISHED |
| FINISHED | — | Estado terminal |

Reglas de la máquina:

Cada transición se persiste en una transacción y solo después se emite por Socket.IO.
Cada transición incrementa Session.version.
En PAUSED se rechazan todas las mutaciones de juego salvo reanudar o finalizar.
Una solicitud de giro recibida antes de la pausa se resuelve de forma atómica: se completa entera o se rechaza, nunca queda a medias.
Si el resultado de un giro ya se persistió antes de la pausa, se conserva: la animación puede detenerse o terminar visualmente y, al reanudar, todos los dispositivos recuperan ese mismo resultado.
Reanudar nunca genera un resultado nuevo ni vuelve a ejecutar la selección aleatoria.

5.11. Casos borde y recuperación

Doble giro: cada acción incluye operationId y se persiste en GameOperation. Si llega el mismo operationId se devuelve el resultado original; si llega uno distinto en una fase inválida, se rechaza con error.
Desconexión del titular del turno: el turno sigue reservado y la pantalla principal muestra su estado. El organizador puede esperar o desactivarlo, lo que avanza el turno.
Desconexión del participante seleccionado: el reto sigue asignado y, al reconectar con su accessToken, retoma el estado. El organizador puede esperar, reasignar o saltar.
Participante desactivado durante el juego: se conserva su historial y queda excluido de futuras selecciones mientras esté inactivo. Si es titular, se avanza el turno; si es el seleccionado, se cancela su asignación vigente y la ronda vuelve a SPIN_PARTICIPANTS; si solo era elegible, sale de la ruleta. Si el organizador lo reactiva y no tiene una asignación resuelta, vuelve a ser elegible.
Reto nunca confirmado: en el MVP no hay temporizador automático; el organizador lo resuelve reasignando o saltando.
Reinicio del servidor: el estado se reconstruye desde Session, Turn, TurnActivation y ChallengeAssignment, se ejecuta la reconciliación y los clientes reciben state:sync al reconectar.
Cambios de estado fuera de orden: el cliente descarta snapshots con version menor al que ya tiene.

6. Sincronización en tiempo real

Se utilizará Socket.IO.

Salas

Todos los dispositivos se conectan a una sala derivada del identificador de la sesión:

session:{sessionId}:display: pantalla del televisor.
session:{sessionId}:admin: panel del organizador.
participant:{participantId}: socket individual de cada participante.

Reglas del contrato

Toda acción Cliente → Servidor incluye un operationId y responde con un ACK { ok, data } o { ok: false, error }.
El servidor emite el resultado a las salas correspondientes y nunca acepta resultados calculados por el cliente.
Al conectar o reconectar, el cliente solicita el estado completo y recibe state:sync.
Cada mensaje de estado incluye Session.version; el cliente descarta mensajes con version menor al que ya tiene.

Sincronización de animaciones

La selección se persiste antes de emitir el evento; la animación es solo su representación visual.
El evento de resultado incluye operationId, sessionVersion, el identificador seleccionado, startedAt y animationDuration.

```json
{
  "operationId": "op-123",
  "sessionVersion": 25,
  "selectedParticipantId": "participant-id",
  "startedAt": "2026-12-04T15:00:00.000Z",
  "animationDuration": 5000
}
```

Todos los dispositivos animan usando startedAt como referencia temporal común.
Quien se conecta a mitad del giro recibe state:sync con el resultado ya persistido: muestra el estado final o el progreso restante, sin reiniciar la animación desde cero.

Eventos principales

| Evento | Dirección | Destino | Descripción |
|---|---|---|---|
| session:join | Cliente → Servidor | ACK | Entrar a una sesión con rol (participant, display, admin) y credenciales |
| state:sync | Servidor → Cliente | Solicitante | Snapshot completo: sesión, participantes, elegibles, retos de la sesión, turno, reto vigente y version |
| participant:registered | Servidor → Clientes | display, admin | Nuevo participante |
| participant:updated | Servidor → Clientes | Todas | Cambio de nombre, conexión o estado activo |
| participant:removed | Servidor → Clientes | Todas | Participante desactivado o retirado |
| game:started | Servidor → Clientes | Todas | Inicio del juego |
| game:paused | Servidor → Clientes | Todas | Juego pausado |
| game:resumed | Servidor → Clientes | Todas | Juego reanudado |
| turn:activated | Servidor → Clientes | Titular y todas | Habilitar el giro de la ruleta principal |
| wheel:spin | Cliente → Servidor | ACK | Solicitar giro principal (solo el titular) |
| wheel:result | Servidor → Clientes | Todas | Resultado de la ruleta principal |
| challenge:create | Cliente → Servidor | ACK | Crear un reto de la sesión (solo admin) |
| challenge:update | Cliente → Servidor | ACK | Editar o activar/desactivar un reto (solo admin) |
| challenge:activated | Servidor → Clientes | Seleccionado y todas | Habilitar la ruleta de retos |
| challenge:spin | Cliente → Servidor | ACK | Solicitar giro de retos (solo el seleccionado) |
| challenge:assigned | Servidor → Clientes | Todas | Reto seleccionado |
| challenge:completed | Servidor → Clientes | Todas | Reto confirmado como cumplido |
| challenge:reassigned | Servidor → Clientes | Todas | Nuevo reto para el mismo participante |
| challenge:skipped | Servidor → Clientes | Todas | Reto resuelto sin cumplirse |
| game:updated | Servidor → Clientes | Todas | Cambio de estado o de fase |
| game:finished | Servidor → Clientes | Todas | Juego finalizado |
| error | Servidor → Cliente | Solicitante | Error de validación o autorización |

El detalle de payloads se documentará en docs/EVENTS.md.

Consideraciones técnicas
El backend será la fuente de verdad.
Los resultados aleatorios se generarán en el servidor con crypto.randomInt.
Los eventos deberán validar sesión, rol, participante, fase y titularidad del turno.
Las solicitudes duplicadas se resolverán con GameOperation: el mismo operationId devuelve el mismo resultado y un operationId distinto en fase inválida se rechaza.
La reconexión recupera el estado actual mediante state:sync.
Los cambios de estado se persisten en una transacción antes de emitirse.
La pausa bloquea todas las mutaciones del juego salvo reanudar o finalizar.
Para el MVP se usará una sola instancia del backend; si se escala a varias instancias, se necesitará un adaptador compartido (Redis) para salas y eventos.
Las animaciones se ejecutarán en los clientes usando el resultado autorizado por el servidor.
7. Modelo de datos inicial

El modelo lógico se ajusta a las reglas anteriores y a las restricciones de SQLite/Prisma.

Responsabilidades por entidad

| Entidad | Responsabilidad |
|---|---|
| Session | Estado actual de la sesión y fase vigente |
| Participant | Identidad y estado del invitado |
| Turn | Posición en la cola |
| TurnActivation | Activación concreta de una posición de la cola |
| Challenge | Retos digitados por el organizador para la sesión |
| ChallengeAssignment | Asignación y resolución de retos |
| GameOperation | Idempotencia de solicitudes |
| GameEvent | Historial y auditoría |

GameEvent no se usa como Event Sourcing: el estado actual vive en las entidades principales y los eventos son el historial.

Session
id (String, cuid)
code (String, único, no secuencial)
name
status (String: WAITING | READY | PLAYING | PAUSED | FINISHED)
phase (String: SPIN_PARTICIPANTS | SPIN_CHALLENGE | CHALLENGE_ACTIVE | null; se conserva durante PAUSED)
version (Int; bloqueo optimista e incremento en cada transición)
organizerTokenHash (String, único)
currentTurnActivationId (nullable)
selectedParticipantId (nullable)
activeChallengeAssignmentId (nullable)
createdAt
startedAt
finishedAt

Participant
id (String, cuid)
sessionId
name
accessTokenHash (String, único)
connectionStatus (String: connected | disconnected)
isActive (Boolean; permite al organizador desactivar)
joinedAt

La identidad es id/accessToken; no hay unicidad por nombre.

Turn
id
sessionId
participantId
turnNumber (Int)
createdAt

Restricción: único (sessionId, turnNumber). Turn solo representa una posición fija de la cola.

TurnActivation
id
turnId
activationNumber (Int)
status (String: ACTIVE | COMPLETED | CANCELLED)
startedAt
completedAt

Restricciones: único (turnId, activationNumber); una sola activación ACTIVE por sesión, validada en transacción. Cada vuelta de la cola crea una activación nueva.

Challenge
id
sessionId
title
description (nullable)
category (nullable, String)
isActive
createdAt

Los retos pertenecen a la sesión y los digita el organizador; se pueden agregar o desactivar antes y durante el juego.

ChallengeAssignment
id
sessionId
turnActivationId
participantId
challengeId
status (String: ASSIGNED | COMPLETED | SKIPPED | CANCELLED)
assignedAt
completedAt

Un solo ChallengeAssignment vigente (ASSIGNED) por participante y por activación, validado en transacción. Una reasignación cancela el anterior y crea uno nuevo; el historial se conserva.

GameOperation
id (String, cuid)
sessionId
operationId (String)
type (String)
status (String: PROCESSING | COMPLETED | FAILED)
result (String, JSON serializado)
createdAt

Restricción: único (sessionId, operationId). Persiste la idempotencia ante reconexiones y reinicios del servidor.

GameEvent
id
sessionId
participantId (nullable)
eventType
eventData (String, JSON serializado)
createdAt

Registro append-only para historial y auditoría; no se edita.

Elegibilidad

No es una entidad ni una columna: se calcula como los participantes activos que no tienen ninguna asignación en estado COMPLETED o SKIPPED dentro de la sesión. Las asignaciones CANCELLED no cuentan.

Estado del juego (GameState)

No se persiste una tabla de estado global. El estado actual se reconstruye a partir de Session (status, phase y referencias), Participant, Turn, TurnActivation y ChallengeAssignment. Session.version permite detectar y ordenar actualizaciones.

Reconciliación al iniciar el servidor

Antes de aceptar conexiones, el servidor detecta y corrige estados inconsistentes:

Más de una asignación ASSIGNED para el mismo participante o la misma activación: se conserva la más reciente y se cancelan las demás.
Participante seleccionado sin asignación vigente: se limpia la selección y se ajusta la fase.
Activación ACTIVE que no coincide con Session.phase: se corrige según la asignación vigente.
Sesión FINISHED con asignaciones pendientes: se cierran como CANCELLED.

Cada ajuste se registra en GameEvent.

Índices mínimos
Session.code
Participant.sessionId + isActive
Challenge.sessionId + isActive
Turn.sessionId + turnNumber
TurnActivation.turnId + activationNumber
ChallengeAssignment.sessionId + status
ChallengeAssignment.participantId + status
ChallengeAssignment.turnActivationId
GameOperation.sessionId + operationId
GameEvent.sessionId + createdAt

8. Seguridad y validaciones
Identidad y acceso
El organizador recibe un organizerToken al crear la sesión; se guarda solo su hash y se exige en todas las acciones administrativas.
Cada participante recibe un accessToken; se guarda solo su hash y se valida en cada acción y reconexión.
Los códigos de sesión se generan con crypto.randomInt sobre un alfabeto sin caracteres ambiguos (mínimo 6 caracteres) y se verifica su unicidad.
El código de sesión no otorga permisos administrativos.
Validación de acciones
Validar todos los payloads con Zod (tipos, longitudes y valores permitidos).
Validar que la sesión exista, esté en la fase correcta y que el participante pertenezca a ella.
Impedir que un participante gire fuera de su turno o de su fase.
Impedir múltiples giros simultáneos mediante operationId y transacciones.
Rechazar acciones cuando el juego está pausado o finalizado.
Limitar la tasa de solicitudes en join, spin y acciones administrativas.
Aleatoriedad y datos
Generar todos los resultados aleatorios en el servidor con crypto.randomInt.
No aceptar del cliente resultados, índices ni participantes ganadores.
No exponer tokens de otros participantes en los eventos.
Restringir CORS al origen de la aplicación y no registrar tokens en logs.
Eliminar o anonimizar los nombres al eliminar una sesión.
9. Estrategia de migración SQLite a MSSQL

La aplicación comenzará utilizando SQLite.

Para preparar la migración:

Centralizar las consultas y operaciones de persistencia.
Definir interfaces de repositorio y transacciones delimitadas.
Evitar SQL específico de SQLite dentro de los módulos de negocio.
Definir relaciones y restricciones desde el modelo de datos.
Utilizar identificadores compatibles con ambas bases de datos.
Evitar depender de funciones exclusivas del motor.
Modelar enums y JSON como String validados en código, y fechas en UTC.
No depender de índices parciales ni de comportamientos propios de SQLite.
Mantener scripts y procedimientos de migración documentados.
Validar los datos después de cada migración.

La migración a SQL Server deberá contemplar:

Configuración de conexión.
Cambio del proveedor del ORM.
Generación de migraciones específicas.
Recreación de índices y restricciones únicas.
Conversión y validación de tipos de datos.
Revisión de la sensibilidad a mayúsculas en códigos y nombres.
Ajuste de concurrencia: SQLite serializa escrituras; SQL Server requiere transacciones explícitas y control de versión.
Migración de registros existentes.
Pruebas de integridad.
Pruebas de integración de persistencia con ambos motores antes de la migración definitiva.
Pruebas funcionales completas.

La aplicación no deberá requerir modificaciones en sus reglas de negocio por el cambio de base de datos.

10. Estructura propuesta del proyecto
```text
ruleta-familiar/
│
├── client/
│   ├── src/
│   │   ├── assets/
│   │   │   └── wallpaper-tv-1920x1080.webp
│   │   ├── components/
│   │   │   ├── wheels/
│   │   │   ├── participants/
│   │   │   ├── challenges/
│   │   │   └── common/
│   │   ├── pages/
│   │   │   ├── Home/
│   │   │   ├── Registration/
│   │   │   ├── Lobby/
│   │   │   ├── Participant/
│   │   │   ├── Display/
│   │   │   └── Admin/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── socket/
│   │   ├── types/
│   │   ├── utils/
│   │   └── App.tsx
│   └── vite.config.ts
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── repositories/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── sockets/
│   │   ├── middleware/
│   │   ├── game/
│   │   │   ├── engine.ts
│   │   │   ├── rules.ts
│   │   │   └── rng.ts
│   │   ├── database/
│   │   ├── types/
│   │   ├── utils/
│   │   └── app.ts
│   ├── tests/
│   └── prisma/
│       └── schema.prisma
│
├── shared/
│   ├── types/
│   └── events/
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── EVENTS.md
│   └── GAME_RULES.md
│
├── PLAN.md
├── package.json
└── README.md
```

11. Fases de desarrollo
Fase 1. Configuración del proyecto y arquitectura
Crear repositorio.
Configurar React, Vite y TypeScript.
Configurar Node.js y Express.
Configurar Socket.IO.
Configurar Prisma y SQLite.
Configurar Vitest.
Definir tipos y contrato de eventos compartidos en shared/.
Definir estructura de carpetas, variables de entorno y lint.

Resultado: proyecto base ejecutándose, con pruebas y contrato compartido.

Fase 2. Modelo de datos y motor de reglas
Implementar el esquema Prisma con restricciones e índices.
Implementar el motor de juego con funciones puras y RNG inyectable.
Implementar la máquina de estados de sesión, ronda y activaciones de turno.
Implementar la elegibilidad derivada y la regla de los últimos dos.
Crear pruebas unitarias del motor con semilla.

Resultado: reglas del juego implementadas y probadas antes de cualquier interfaz.

Fase 3. Sesiones e inscripción
Crear sesiones con organizerToken.
Generar códigos de acceso no adivinables.
Crear enlace de inscripción, código QR y flujo de recuperación por accessToken.
Registrar participantes (nombres duplicados permitidos).
Cerrar la inscripción al iniciar el juego y habilitar modo espectador.
Mostrar sala de espera.
Sincronizar participantes.

Resultado: varios usuarios pueden ingresar y reconectar a una misma sesión.

Fase 4. Socket.IO y sincronización
Implementar salas por rol y autenticación del socket.
Implementar state:sync y versionado del estado.
Implementar ACKs, errores e idempotencia con operationId.
Implementar reconexión con recuperación de identidad.
Sincronizar animaciones con startedAt y animationDuration.

Resultado: todos los dispositivos comparten el mismo estado y se recuperan ante desconexiones.

Fase 5. Pantallas de televisor y celulares
Crear pantalla de televisor con el wallpaper, la ruleta protagonista y el QR de inscripción.
Crear pantalla de participante con una única acción clara.
Implementar estados de espera, turno, selección, reto y finalización.

Resultado: interfaces de TV y móvil funcionando contra el estado sincronizado.

Fase 6. Ruleta de participantes y turnos
Diseñar y animar la ruleta.
Implementar selección aleatoria en servidor con crypto.randomInt.
Controlar exclusión de participantes y del titular del turno.
Implementar TurnActivation y el avance circular de la cola.
Sincronizar resultados y animaciones.

Resultado: ruleta de participantes funcional y resistente a dobles clics.

Fase 7. Retos y administración
Permitir al organizador digitar y administrar los retos de la sesión.
Diseñar la ruleta de retos y su selección sin repetición.
Reiniciar y barajar el catálogo cuando se agote en la sesión.
Asignar, confirmar, reasignar y saltar retos.
Crear el panel: participantes conectados, retos con vista previa, pausa, historial y finalización con confirmación.
Implementar el botón de emergencia para desbloquear una ronda.
Mostrar quiénes ya cumplieron y el progreso.

Resultado: aplicación completa y administrable.

Fase 8. Pruebas, recuperación y optimización
Pruebas unitarias del motor de juego con RNG con semilla.
Pruebas de integración Socket.IO con dos o más clientes.
Pruebas de conexión simultánea.
Pruebas de reconexión y recuperación de identidad.
Pruebas de doble clic e idempotencia.
Pruebas de autorización y de operaciones fuera de fase.
Pruebas de pausa y reanudación.
Pruebas de persistencia y reinicio del servidor.
Implementar y probar la reconciliación de estados al iniciar el servidor.
Pruebas manuales en móvil y televisor.

Resultado: primera versión estable.

Fase 9. Despliegue y puesta en producción
Configurar variables de entorno.
Habilitar HTTPS obligatorio.
Configurar CORS, logs estructurados y manejo de errores.
Configurar copias de seguridad de SQLite.
Configurar monitoreo básico y estrategia de recuperación ante fallos.
Documentar el procedimiento de despliegue.

Resultado: aplicación desplegada y operable.

Fase 10. Migración a MSSQL (post-MVP)
Configurar SQL Server.
Preparar migraciones y pruebas de integración de persistencia con ambos motores.
Migrar información.
Validar relaciones y tipos de datos.
Ejecutar pruebas de regresión.

Resultado: aplicación compatible con MSSQL.

12. Criterios de aceptación

La primera versión se considerará funcional cuando:

Un organizador pueda crear una sesión.
El código de sesión no sea adivinable y el panel exija organizerToken.
Los invitados puedan registrarse desde sus celulares, incluso con nombres repetidos.
La inscripción se cierre al iniciar el juego y los rezagados entren como espectadores.
El organizador pueda digitar los retos de la sesión y la ruleta use solo sus retos activos.
No se pueda iniciar el juego sin al menos un reto activo.
El televisor muestre los participantes inscritos.
La pantalla del televisor use el wallpaper definido, sin deformación y con contraste suficiente.
Cada celular habilite el botón únicamente durante su turno y su fase.
La ruleta principal se sincronice en todos los dispositivos.
Los resultados sean generados exclusivamente por el servidor.
Un doble clic genere un único giro.
La persona seleccionada pueda girar la ruleta de retos.
Los participantes que ya cumplieron desaparezcan de la primera ruleta.
Los dos últimos participantes sean procesados correctamente.
El último participante reciba su reto sin girar la primera ruleta.
Un reto sin confirmar pueda reasignarse o saltarse sin bloquear el juego.
Un reto reasignado mantenga al participante elegible hasta que la nueva asignación se resuelva.
Una pausa durante un giro conserve el resultado ya persistido y no genere uno nuevo.
El juego pueda pausarse, reanudarse y finalizar correctamente.
El participante que recarga o reconecta conserve su identidad y su estado.
El estado se conserve ante un reinicio del servidor.
El servidor detecte y corrija estados inconsistentes al iniciar.
13. Consideraciones para el desarrollo
Priorizar una experiencia sencilla para personas de todas las edades.
Diseñar botones grandes y fáciles de identificar.
Utilizar textos claros y alto contraste, legibles a distancia en el televisor.
Evitar registros o configuraciones complicadas.
Mostrar el enlace de inscripción como código QR en la pantalla principal.
Optimizar para dispositivos móviles.
Reproducir sonidos solo después de una interacción del usuario, porque los navegadores bloquean el autoplay.
Mantener React con Vite, sin Next.js, para evitar complejidad innecesaria en el MVP.
Mantener una arquitectura modular.
Separar la lógica del juego de la interfaz.
Garantizar que el servidor controle todas las operaciones importantes.
14. Alcance de la primera versión (MVP)

La primera versión incluirá:

Inscripción de participantes.
Recuperación de identidad por accessToken.
Modo espectador para quien llega tarde.
Sala de espera.
Código QR de inscripción.
Pantalla principal para televisor.
Interfaz individual para celulares.
Ruleta de participantes.
Captura de retos por el organizador.
Vista previa de retos.
Ruleta de retos.
Gestión de turnos.
Eliminación de participantes.
Regla de los dos últimos participantes.
Progreso y lista de quiénes ya cumplieron.
Reasignación y salto de retos.
Botón de emergencia para desbloquear rondas.
Pausa y reanudación.
Confirmación antes de finalizar.
Panel básico del organizador.
Sincronización en tiempo real.
Persistencia en SQLite.

Funciones futuras:

Personalización visual por cumpleaños.
Carga de fotografías.
Filtros de retos por categoría.
Sonidos y efectos especiales.
Estadísticas.
Múltiples sesiones simultáneas.
Adaptador Redis para escalar Socket.IO a varias instancias.
Migración a MSSQL.

Principio fundamental del proyecto:

El backend es la autoridad sobre el estado del juego, los turnos, las selecciones aleatorias y las autorizaciones. Los clientes únicamente solicitan acciones y presentan visualmente los resultados sincronizados.

15. Decisiones de diseño adoptadas

Estas reglas no estaban explícitas en la versión 1.0 y se adoptan como base para el desarrollo:

La cola de turnos es circular y sigue el orden de inscripción; el titular puede volver a tener turno aunque ya haya cumplido su reto.
La inscripción se cierra al iniciar el juego; quien llega tarde entra como espectador.
La elegibilidad es derivada y solo se pierde con una asignación COMPLETED o SKIPPED; las CANCELLED no cuentan.
Cada vuelta de la cola crea un TurnActivation, de modo que el historial distingue cada ronda de una misma posición.
Los resultados se persisten antes de emitir la animación y todos los dispositivos la sincronizan con startedAt.
La pausa durante un giro conserva el resultado ya persistido; reanudar no genera otro resultado.
GameEvent es historial y auditoría, no Event Sourcing; el estado actual vive en las entidades principales.
El servidor reconcilia estados inconsistentes al iniciar y registra los ajustes en GameEvent.
Cuando el catálogo de retos se agota en una sesión, se reinicia y se baraja.
El organizador puede reasignar o saltar un reto; saltar cuenta como cumplido.
No hay temporizadores automáticos en el MVP; las acciones del organizador resuelven los bloqueos.
La pausa suspende todas las mutaciones del juego excepto reanudar o finalizar.
Los retos no están predefinidos: los digita el organizador y pertenecen a la sesión; se pueden agregar durante el juego y entran en las selecciones siguientes.
El juego requiere al menos dos participantes activos y un reto activo para iniciar.

Si alguna de estas reglas no coincide con la intención del organizador, debe ajustarse antes de la Fase 6.