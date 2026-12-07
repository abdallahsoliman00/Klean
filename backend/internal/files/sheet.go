package files

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"path"
	"strings"

	"github.com/xuri/excelize/v2"

	"klean/backend/internal/config"
)

// Sheet is one sheet of a SheetPreview: its cells as they display, nil for
// empty ones, from A1 to the last used cell.
type Sheet struct {
	Name      string      `json:"name"`
	Rows      [][]*string `json:"rows"`
	Truncated bool        `json:"truncated"`
}

// SheetPreview is what /preview answers for a workbook or CSV file.
type SheetPreview struct {
	Sheets []Sheet `json:"sheets"`
}

// MakeSheetPreview reads an xlsx, xlsm or csv file into its preview, as JSON.
func MakeSheetPreview(name string, data []byte) ([]byte, error) {
	var p SheetPreview
	var err error
	if Ext(name) == ".csv" {
		p, err = csvPreview(name, data)
	} else {
		p, err = workbookPreview(data)
	}
	if err != nil {
		return nil, err
	}
	return json.Marshal(p)
}

func csvPreview(name string, data []byte) (SheetPreview, error) {
	r := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, []byte("\xEF\xBB\xBF"))))
	r.FieldsPerRecord, r.LazyQuotes = -1, true
	records, err := r.ReadAll()
	if err != nil {
		return SheetPreview{}, err
	}
	sheet := Sheet{Name: strings.TrimSuffix(path.Base(name), path.Ext(name))}
	sheet.Rows, sheet.Truncated = grid(len(records), widest(records), func(row, col int) string {
		if col < len(records[row]) {
			return records[row][col]
		}
		return ""
	})
	return SheetPreview{Sheets: []Sheet{sheet}}, nil
}

func widest(rows [][]string) int {
	n := 0
	for _, r := range rows {
		n = max(n, len(r))
	}
	return n
}

// workbookPreview shows each sheet's cells formatted as Excel would. A
// formula saved without its value (as openpyxl saves them) is calculated.
func workbookPreview(data []byte) (SheetPreview, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		return SheetPreview{}, err
	}
	defer f.Close()
	p := SheetPreview{Sheets: []Sheet{}}
	for _, name := range f.GetSheetList() {
		rows, err := f.GetRows(name)
		if err != nil {
			return SheetPreview{}, err
		}
		height, width := len(rows), widest(rows)
		// formulas without values read as empty, and GetRows drops trailing empty cells: the sheet's
		// own dimension says how far it really goes
		if dim, err := f.GetSheetDimension(name); err == nil {
			if _, last, ok := strings.Cut(dim, ":"); ok {
				if col, row, err := excelize.CellNameToCoordinates(last); err == nil {
					height, width = max(height, row), max(width, col)
				}
			}
		}
		sheet := Sheet{Name: name}
		sheet.Rows, sheet.Truncated = grid(height, width, func(row, col int) string {
			if row < len(rows) && col < len(rows[row]) && rows[row][col] != "" {
				return rows[row][col]
			}
			cell, _ := excelize.CoordinatesToCellName(col+1, row+1)
			if formula, _ := f.GetCellFormula(name, cell); formula == "" {
				return ""
			}
			v, _ := f.CalcCellValue(name, cell)
			return v
		})
		p.Sheets = append(p.Sheets, sheet)
	}
	return p, nil
}

// grid reads up to MaxSheetRows by MaxSheetCols cells, and reports whether
// there were more. Rows and columns empty to the end are left off.
func grid(height, width int, cell func(row, col int) string) ([][]*string, bool) {
	truncated := height > config.MaxSheetRows || width > config.MaxSheetCols
	height, width = min(height, config.MaxSheetRows), min(width, config.MaxSheetCols)
	rows := make([][]*string, height)
	lastRow, lastCol := -1, -1
	for r := range height {
		rows[r] = make([]*string, width)
		for c := range width {
			if v := cell(r, c); v != "" {
				rows[r][c] = &v
				lastRow, lastCol = r, max(lastCol, c)
			}
		}
	}
	rows = rows[:lastRow+1]
	for r := range rows {
		rows[r] = rows[r][:lastCol+1]
	}
	return rows, truncated
}
