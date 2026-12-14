type WccPreviewTemplateProps = {
  data: {
    clientCode?: string;
    clientName?: string;
    wccType?: "NORMAL" | "RIG_RATE" | "CATERING";

    vendorNumber?: string;
    vendorName?: string;

    agreementNo?: string;
    poNumber?: string;

    wellName?: string;
    jobDescription?: string;
    networkAct?: string;
    serviceEntryNumber?: string;

    remarks?: string;
    prNo?: string;

    preparedByName?: string;
    preparedByTitle?: string;

    signature?: string | null;

    lineItems?: any[];
  };
};

function fmt(v: any) {
  if (
    v === undefined ||
    v === null ||
    v === ""
  ) {
    return "";
  }

  const n = Number(v);

  if (Number.isNaN(n)) {
    return "";
  }

  return n.toLocaleString(
    undefined,
    {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  );
}

const cellBase =
  "border border-black px-1 py-0.5 align-middle";

const labelCell =
  `${cellBase} font-semibold bg-neutral-100`;

export default function WccPreviewTemplate({
  data,
}: WccPreviewTemplateProps) {
  const isRigRate =
    data.wccType === "RIG_RATE";

  const lineItems =
    data.lineItems || [];

  const clientAbbrev =
    data.clientCode ||
    data.clientName ||
    "";

  const headerTitle =
    (data.clientName || "").toUpperCase();

  const networkLabel =
    `Network / Act. / Act. El. (${clientAbbrev})`;

  const behalfLabel =
    `For and on behalf of ${clientAbbrev}`;

  const totalUsd =
    lineItems.reduce(
      (s, i) =>
        s + (Number(i.amountUsd) || 0),
      0,
    );

  const totalNgn =
    lineItems.reduce(
      (s, i) =>
        s + (Number(i.amountNgn) || 0),
      0,
    );

  return (
    <div
      className="bg-white border border-black w-full mx-auto text-black"
      style={{
        aspectRatio: "11 / 8.5",
      }}
    >
      <div className="text-[9.5px] leading-tight">

        {/* ── Title Banner ─────────────────────────────────────────────── */}

        <div
          className="text-center py-1 border-b border-black"
          style={{
            backgroundColor: "#FFC000",
          }}
        >
          <div className="font-bold text-[11px]">
            {headerTitle}
          </div>

          <div className="font-bold text-[10px] mt-0.5">
            WORK COMPLETION CERTIFICATE (WCC)
          </div>
        </div>

        {/* ── Header Info Grid ─────────────────────────────────────────── */}

        <table className="w-full border-collapse">
          <tbody>

            <tr>
              <td
                className={labelCell}
                style={{ width: "18%" }}
              >
                Vendor Number:
              </td>

              <td
                className={cellBase}
                style={{ width: "27%" }}
              >
                {data.vendorNumber}
              </td>

              <td
                className={labelCell}
                style={{ width: "17%" }}
              >
                Remarks
              </td>

              <td className={cellBase}>
                {data.remarks}
              </td>
            </tr>

            <tr>
              <td className={labelCell}>
                Vendor Name:
              </td>

              <td className={cellBase}>
                {data.vendorName}
              </td>

              <td className={labelCell}>
                PR No:
              </td>

              <td className={cellBase}>
                {data.prNo}
              </td>
            </tr>

            <tr>
              <td className={labelCell}>
                Uniterm agreement no:
              </td>

              <td className={cellBase}>
                {data.agreementNo}
              </td>

              <td className={labelCell}>
                Po Number:
              </td>

              <td className={cellBase}>
                {data.poNumber}
              </td>
            </tr>

            <tr>
              <td className={labelCell}>
                Well name:
              </td>

              <td className={cellBase}>
                {data.wellName}
              </td>

              <td className={labelCell}>
                Number of items:
              </td>

              <td className={cellBase}>
                {lineItems.length}
              </td>
            </tr>

            <tr>
              <td className={labelCell}>
                {networkLabel}
              </td>

              <td className={cellBase}>
                {data.networkAct}
              </td>

              <td className={labelCell}>
                JOB Description:
              </td>

              <td className={cellBase}>
                {data.jobDescription}
              </td>
            </tr>

            <tr>
              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td className={labelCell}>
                Service Entry #:
              </td>

              <td className={cellBase}>
                {data.serviceEntryNumber}
              </td>
            </tr>

          </tbody>
        </table>

        {/* ── Job Description Section Bar ──────────────────────────────── */}

        <table className="w-full border-collapse">
          <tbody>
            <tr>
              <td className={cellBase}>
                {data.jobDescription}
              </td>
            </tr>
          </tbody>
        </table>

        {/* ── Line Items Table ─────────────────────────────────────────── */}

        <table className="w-full border-collapse">
          <thead>

            {isRigRate ? (
              <>
                <tr>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Number
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Agreement Service Item Number
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    DESCRIPTION
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Actual QTY
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    UOM
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Split(%)
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Effective QTY
                  </th>

                  <th
                    colSpan={2}
                    className={`${cellBase} bg-neutral-200 text-center`}
                  >
                    RATE
                  </th>

                  <th
                    colSpan={2}
                    className={`${cellBase} bg-neutral-200 text-center`}
                  >
                    TOTAL
                  </th>

                </tr>

                <tr>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    US$
                  </th>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    NGN
                  </th>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    US$
                  </th>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    NGN
                  </th>

                </tr>
              </>
            ) : (
              <>
                <tr>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Number
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    Agreement Service Item Number
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    DESCRIPTION
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    QTY
                  </th>

                  <th
                    colSpan={2}
                    className={`${cellBase} bg-neutral-200 text-center`}
                  >
                    RATE
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    US$
                  </th>

                  <th
                    rowSpan={2}
                    className={`${cellBase} bg-neutral-200`}
                  >
                    NGN
                  </th>

                </tr>

                <tr>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    US$
                  </th>

                  <th
                    className={`${cellBase} bg-neutral-200`}
                  >
                    NGN
                  </th>

                </tr>
              </>
            )}

          </thead>

          <tbody>

            {lineItems.map(
              (item, idx) => {
                const isMarkup =
                  item.lineRole === "markup";

                return (
                  <tr key={idx}>

                    <td
                      className={`${cellBase} text-center`}
                    >
                      {idx + 1}
                    </td>

                    <td
                      className={`${cellBase} text-center`}
                    >
                      {
                        item.agreementServiceItemNumber
                      }
                    </td>

                    <td className={cellBase}>
                      {item.description}
                    </td>

                    {isRigRate ? (
                      <>
                        <td
                          className={`${cellBase} text-center`}
                        >
                          {item.actualQty}
                        </td>

                        <td
                          className={`${cellBase} text-center`}
                        >
                          {item.uom}
                        </td>

                        <td
                          className={`${cellBase} text-center`}
                        >
                          {item.splitPercent}
                        </td>

                        <td
                          className={`${cellBase} text-center`}
                        >
                          {item.effectiveQty}
                        </td>
                      </>
                    ) : (
                      <td
                        className={`${cellBase} text-right`}
                      >
                        {isMarkup
                          ? ""
                          : item.quantity}
                      </td>
                    )}

                    <td
                      className={`${cellBase} text-right`}
                    >
                      {isMarkup
                        ? ""
                        : fmt(item.rateUsd)}
                    </td>

                    <td
                      className={`${cellBase} text-right`}
                    >
                      {isMarkup
                        ? ""
                        : fmt(item.rateNgn)}
                    </td>

                    <td
                      className={`${cellBase} text-right`}
                    >
                      {fmt(item.amountUsd)}
                    </td>

                    <td
                      className={`${cellBase} text-right`}
                    >
                      {fmt(item.amountNgn)}
                    </td>

                  </tr>
                );
              },
            )}

            {/* ── Totals ──────────────────────────────────────────────── */}

            <tr className="font-bold">

              <td
                colSpan={
                  isRigRate
                    ? 9
                    : 6
                }
                className={`${cellBase} text-right pr-4`}
              >
                TOTAL
              </td>

              <td
                className={`${cellBase} text-right`}
              >
                {fmt(totalUsd)}
              </td>

              <td
                className={`${cellBase} text-right`}
              >
                {fmt(totalNgn)}
              </td>

            </tr>

          </tbody>
        </table>

        {/* ── Signature Table ──────────────────────────────────────────── */}

        <table className="w-full border-collapse">
          <thead>

            <tr>

              <th
                className={`${cellBase} bg-neutral-200`}
              >
                Action
              </th>

              <th
                className={`${cellBase} bg-neutral-200`}
              >
                Name
              </th>

              <th
                className={`${cellBase} bg-neutral-200`}
              >
                REF INDICATOR
              </th>

              <th
                className={`${cellBase} bg-neutral-200`}
              >
                Date
              </th>

              <th
                className={`${cellBase} bg-neutral-200`}
              >
                Sign
              </th>

            </tr>

          </thead>

          <tbody>

            {/* Vendor signature row */}

            <tr>

              <td className={cellBase}>
                Signed For and on behalf of Vendor
              </td>

              <td className={cellBase}>
                {data.preparedByName}
              </td>

              <td className={cellBase}>
                {data.preparedByTitle}
              </td>

              <td className={cellBase}>
                {new Date()
                  .toLocaleDateString(
                    "en-GB",
                    {
                      day: "2-digit",
                      month: "short",
                      year: "2-digit",
                    },
                  )
                  .replace(/ /g, "/")}
              </td>

              <td
                className={`${cellBase} h-16`}
              >
                {data.signature ? (
                  <img
                    src={data.signature}
                    alt="Vendor signature"
                    className="mx-auto max-h-12 max-w-full object-contain"
                  />
                ) : null}
              </td>

            </tr>

            {/* Client signature row */}

            <tr>

              <td className={cellBase}>
                {behalfLabel}
              </td>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td
                className={`${cellBase} h-16`}
              ></td>

            </tr>

            <tr>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

              <td className={cellBase}></td>

            </tr>

          </tbody>
        </table>

      </div>
    </div>
  );
}