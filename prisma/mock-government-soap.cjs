const https = require('node:https');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { Builder } = require('xml2js');

const hostname = 'rice-soap.fixture.test';
if (process.env.NODE_ENV === 'production' || process.env.SOAP_HOSTNAME !== hostname) {
  throw new Error('Use this SOAP fixture only with SOAP_HOSTNAME=rice-soap.fixture.test on local');
}

const date = process.env.RICE_FIXTURE_DATE ?? new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Bangkok', dateStyle: 'short',
}).format(new Date());
const thaiDate = (day) => {
  const [year, month, dateOfMonth] = day.split('-');
  return `${dateOfMonth}/${month}/${Number(year) + 543}`;
};
const expiry = new Date(new Date(`${date}T00:00:00Z`).getTime() + 60 * 86_400_000).toISOString().slice(0, 10);

function license(number, exporter, tonnes) {
  return {
    LicenseNumber: `A-${number}`, Exporter: exporter, Recipient: 'Example Receiver', Buyer: 'Example Buyer',
    Export_Agent: 'Example Agent', CompanyTax: '0000000000000', Product: 'ข้าวหอมมะลิไทย',
    IssueDate: thaiDate(date), ExpiredDate: thaiDate(expiry), ExportDate: thaiDate(date),
    BuyerCountry: 'Singapore', DestinationCountry: 'Singapore', ExportBy: 'SEA', Vehicle: 'MV RICE TEST',
    PortName: 'แหลมฉบัง', Currency: 'USD', ExchangeRate: '34.5', PermitConditions: 'LOCAL FIXTURE',
    PaperlessDetail: { LicenseDetail: {
      TariffType: '1006.30', NetWeightTON: tonnes, NetWeightUnit: 'TON', NetWeightKGM: tonnes * 1000,
      NetWeightUnitKGM: 'KGM', Quantity: tonnes * 20, QuantityUnit: 'BAGS',
      PricePerUnit: '520', CurrencyPerTON: 'USD', FOB: tonnes * 520, Price: tonnes * 520,
      Incoterms: 'FOB', ProductDescription: 'ข้าวหอมมะลิไทย',
    } },
  };
}

const builder = new Builder();
const request = https.request;
https.request = function (options, onResponse) {
  if (options?.hostname !== hostname) return request.apply(this, arguments);

  const mockRequest = new EventEmitter();
  let body = '';
  mockRequest.write = (chunk) => { body += chunk; };
  mockRequest.end = () => {
    const start = body.match(/<StartDate>(\d{4}-\d{2}-\d{2})/)?.[1];
    const end = body.match(/<EndDate>(\d{4}-\d{2}-\d{2})/)?.[1];
    const headers = start <= date && date <= end ? [
      license('1234567890123', 'Rice Smoke Company', 150),
      license('9900000000003', 'บริษัท ใบอนุญาตนำเข้าทดสอบ จำกัด', 80),
    ] : [];
    const xml = builder.buildObject({
      'soap:Envelope': {
        $: { 'xmlns:soap': 'http://schemas.xmlsoap.org/soap/envelope/' },
        'soap:Body': { GetPaperlessDataResponse: { GetPaperlessDataResult: { LicenseHeader: headers } } },
      },
    });
    queueMicrotask(() => onResponse(Readable.from([xml])));
  };
  return mockRequest;
};
