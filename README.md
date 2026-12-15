# Gojintory

Gojintory es una app de inventario para Android. Funciona sin conexión y guarda los productos y las ventas en una base de datos SQLite en el celular.

## Instalar en Android

En **Releases**, abre la versión más reciente y descarga **Gojintory.apk**. Abre el archivo en el celular y elige **Instalar** o **Actualizar**. Requiere Android 7.0 o posterior.

## Usar el inventario

1. En **Nuevo producto**, escribe el nombre, la versión, el precio unitario en pesos colombianos y la cantidad inicial.
2. Usa **Agregar versión** para registrar otra presentación del mismo producto con su propio precio y cantidad.
3. Pulsa **Vender**, indica las unidades y confirma el total. Puedes consultar el historial en **Ventas**.
4. Cuando se venda la última unidad, busca la versión en **Agotados**. Pulsa **Reponer** para devolverla a **Disponibles**.

## Ejecutar el proyecto

El proyecto usa Expo SDK 56, React Native y TypeScript. Para instalar las dependencias y ejecutar las comprobaciones con Node.js 24, usa estos comandos desde la raíz del proyecto.

```sh
npm ci
npm run typecheck
npm test
```

Con el SDK de Android, JDK 17 y un emulador o celular conectado, genera el proyecto nativo y ejecuta la aplicación.

```sh
npm run prebuild:android
npm run android
```
