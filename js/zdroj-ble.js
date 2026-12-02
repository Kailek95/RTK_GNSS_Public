// Skutecny rover pres Web Bluetooth (sluzba Nordic UART). Popis rozhrani: docs/hardware.md.
(function (root) {
  'use strict';
  const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

  function ZdrojBle() { this.zarizeni = null; this.rx = null; this.dek = new TextDecoder(); }

  ZdrojBle.podporovano = function () { return typeof navigator !== 'undefined' && !!navigator.bluetooth; };

  // naText(text): prichozi data; naOdpojeni(): spojeni spadlo nebo bylo ukonceno.
  ZdrojBle.prototype.start = async function (naText, naOdpojeni) {
    const ja = this;
    this.zarizeni = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'RTK-Rover' }], optionalServices: [SVC] });
    this.zarizeni.addEventListener('gattserverdisconnected', function () { ja.rx = null; if (naOdpojeni) naOdpojeni(); });
    const srv = await this.zarizeni.gatt.connect();
    const s = await srv.getPrimaryService(SVC);
    this.rx = await s.getCharacteristic(RX);
    const tx = await s.getCharacteristic(TX);
    tx.addEventListener('characteristicvaluechanged', function (e) { naText(ja.dek.decode(e.target.value, { stream: true })); });
    await tx.startNotifications();
  };

  ZdrojBle.prototype.stop = function () {
    if (this.zarizeni && this.zarizeni.gatt.connected) this.zarizeni.gatt.disconnect();
  };

  // Posle radek zakladne (rover ho preposle). Konec radku doplni.
  ZdrojBle.prototype.posli = async function (radek) {
    if (!this.rx) throw new Error('Rover není připojený.');
    const data = new TextEncoder().encode(radek.trim() + '\r\n');
    for (let i = 0; i < data.length; i += 20) await this.rx.writeValue(data.slice(i, i + 20));
  };

  root.RTK = root.RTK || {};
  root.RTK.ble = { ZdrojBle: ZdrojBle };
})(typeof self !== 'undefined' ? self : globalThis);
